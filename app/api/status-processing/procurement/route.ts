import {assertLegacyWarehouseGate} from "@/lib/warehouse/legacy-gates";
import {verifiedShippingActuals} from '@/lib/procurement/operations-store';
import {OperationsError} from '@/lib/procurement/operations-policy';
import { registerApprovedOrder,syncPurchasingStage,usesPurchasingWorkflow } from '@/lib/procurement/purchasing-store';
import { after } from 'next/server';
import { dispatchBuyerEmails } from '@/lib/procurement/buyer-email';
import { withAdminActivity } from '@/lib/activity/route';
import { dispatchProcurementReviewEmails } from '@/lib/procurement/reviewEmail';
import { getProcurementOrderLifecycle } from '@/lib/procurement/orderLifecycle';
import { POST_APPROVED_STAGES } from '@/lib/procurement/cancellation-policy';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
// app/api/upload/route.ts
import { prisma } from '@/lib/prisma';
import { random } from 'lodash';
import getFileExt from '@/app/utils/fileExt';
import fileFilter from '@/utils/fileFilter';
import randomGenerator from '@/lib/helpers/randomGenerator';
import { NextResponse } from 'next/server';
import { generateSlug } from '@/utils/slugGenerator';
import xMail from '@/lib/email/xMail2';
import { sendApprovedWhatsAppStatusTemplate } from '@/lib/notifications/whatsappTemplate';
import { reconcileManualProcurementBankPayment } from '@/lib/procurement/manualBankPayment';



 async function activityPOST(request: Request) {

  const access = await requireAdminServiceAccess('procurement','edit');
  if (!access.ok) return access.response;
  if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({message:'Refresh your dashboard and try again.'},{status:403});
  //GET FORM DATA
  const formData = await request.formData();
  if (formData.get('newStatus') === 'cancelled') return NextResponse.json({ statusx: 'ACTION_FAILED', message: 'Use Review cancellation and refund to confirm the fee and refund credit.' }, { status: 409 });
  const pidUser = formData.get('pidUser') as string;
  const pidOrder = formData.get('pidOrder') as string;
  const currentStatus = formData.get('currentStatus') as string;
  const newStatus = formData.get('newStatus') as string;
  const message = formData.get('message') as string;
  const pidMessage = formData.get('pidMessage') as string;

  const allowedStatuses = new Set([
    'message',
    'tracking-number-update',
    'revert_to_approved',
    'on-hold',
    'saved',
    'approved',
    'pending',
    'pay-for-shipping',
    'in-transit',
    'ready-for-pickup',
    'completed',
  ]);

  if (!allowedStatuses.has(newStatus)) {
    return NextResponse.json(
      { statusx: 'ACTION_FAILED', message: 'Invalid procurement status update. Refresh and try again.' },
      { status: 400 },
    );
  }

  const validTransitions: Record<string, string[]> = {
    pending: ['on-hold', 'approved'],
    approved: ['on-hold', 'pay-for-shipping'],
    'pay-for-shipping': ['message', 'revert_to_approved'],
    'in-transit': ['on-hold', 'ready-for-pickup', 'tracking-number-update'],
    'ready-for-pickup': ['on-hold', 'completed'],
    'on-hold': ['pending'],
    'bank-pending-saved-orders': ['saved', 'pending'],
    'bank-pending-shipping-orders': ['pay-for-shipping', 'in-transit'],
    saved: ['message'],
  };

  //INITIAL DETAILS
  const orderShippingCost = formData.get('orderShippingCost') as string;
  const orderTotalCost = formData.get('orderTotalCost') as string;
  const vat = formData.get('vat') as string;
  const serviceCharge = formData.get('serviceCharge') as string;
  const exchangeRate1 = formData.get('exchangeRate1') as string;
  const exchangeRate2 = formData.get('exchangeRate2') as string;
  const exchangeRate3 = formData.get('exchangeRate3') as string;

  let actualWeight = formData.get('actualWeight') as string;
  let actualDomesticShippingCost = formData.get('actualDomesticShippingCost') as string;

  const trackingCompany = formData.get('trackingCompany') as string;
  const trackingNumber = formData.get('trackingNumber') as string;
  const trackingLink = formData.get('trackingLink') as string;

  const additionalCost = formData.get('additionalCost') as string;
  const additionalCostDescription = formData.get('additionalCostDescription') as string;

// console.log('SHIPPING COST: '+orderShippingCost);
// console.log('TOTAL COST: '+orderTotalCost);
// console.log('VAT: '+vat);
// console.log('SERVICE CHARGE: '+serviceCharge);
// console.log('EXCHANGE RATE 1: '+exchangeRate1);
// console.log('EXCHANGE RATE 2: '+exchangeRate2);
// console.log('EXCHANGE RATE 3: '+exchangeRate3);
// console.log('ACTUAL WEIGHT: '+ actualWeight);
// console.log('ACTUAL DOMESTIC SHIPPING COST: '+actualDomesticShippingCost); 
// return;



  //CHECK IF USER PID AND CID EXISTS
  const user = await prisma.users.findUnique({
    where: {
      pidUser: pidUser,
      //userEmail: email,
    },
  });

  const orderRecord = await prisma.orders.findFirst({
    where: {
      pidUser: pidUser,
      pidOrder: pidOrder,
    },
    select: {
      status: true,
      pidAdmin: true,
      shippingMeasurementUnit: true,
      shippingPricingVersion: true,
    },
  });

  if (!user || !orderRecord) {
    return NextResponse.json(
      { statusx: 'ACTION_FAILED', message: 'Order or customer account was not found.' },
      { status: 404 },
    );
  }

  const recordStatus = orderRecord.status || '';
  if (currentStatus && currentStatus !== recordStatus) {
    return NextResponse.json(
      { statusx: 'ACTION_FAILED', message: 'Order status changed in another session. Refresh and try again.' },
      { status: 409 },
    );
  }

  if (!validTransitions[recordStatus]?.includes(newStatus)) {
    return NextResponse.json(
      { statusx: 'ACTION_FAILED', message: `Invalid procurement transition from ${recordStatus || 'unknown'} to ${newStatus}.` },
      { status: 400 },
    );
  }

  try{if(newStatus==='pay-for-shipping')await assertLegacyWarehouseGate(prisma,'PROCUREMENT',pidOrder,'SHIPPING_PAYMENT');else if(newStatus==='ready-for-pickup')await assertLegacyWarehouseGate(prisma,'PROCUREMENT',pidOrder,'READY');else if(newStatus==='completed')await assertLegacyWarehouseGate(prisma,'PROCUREMENT',pidOrder,'COMPLETE');}catch(error){return NextResponse.json({message:error instanceof Error?error.message:'Review warehouse plans first.'},{status:409});}
  if (recordStatus === 'approved' && newStatus === 'pay-for-shipping') {
    try{const verified=await prisma.$transaction(async tx=>(await usesPurchasingWorkflow(tx,pidOrder))?verifiedShippingActuals(tx,pidOrder):null);if(verified){actualWeight=verified.billable;actualDomesticShippingCost=verified.domesticRmb;}}
    catch(e){return NextResponse.json({message:e instanceof OperationsError?e.message:'Unable to verify the warehouse records.'},{status:409});}
    const deviceLifecycle = await getProcurementOrderLifecycle(pidOrder);
    const deviceOnly = deviceLifecycle.deviceShipping.enabled && deviceLifecycle.deviceShipping.otherLines === 0;
    const actualWeightValue = Number(actualWeight);
    const actualDomesticShippingCostValue = Number(actualDomesticShippingCost);

    if (!Number.isFinite(actualWeightValue) || (deviceOnly ? actualWeightValue !== 0 : actualWeightValue <= 0) || !Number.isFinite(actualDomesticShippingCostValue) || actualDomesticShippingCostValue < 0) {
      return NextResponse.json(
        {
          statusx: 'ACTION_FAILED',
          message: `Actual ${orderRecord.shippingMeasurementUnit === 'CBM' ? 'volume' : 'weight'} and domestic shipping cost are required to move this order to Pay for Shipping.`,
        },
        { status: 400 },
      );
    }
  }



  //SEND ONLY MESSAGE NOTIFICATION
  if(newStatus == 'message'){
    const messagex = await prisma.messages.create({
      data: {
              pidMessage: pidMessage,
              pidOrder: pidOrder,
              pidFrom: 'hello@sureimports.com',
              pidTo: user?.userEmail,
              fullName: user?.userFirstname,
              messageTitle: 'Admin Message: '+newStatus.toUpperCase(),
              messageContent: message,
              messageStatus:    'unread',
              createdAt:       new Date(),
              updatedAt:       new Date(),
            },
          });
 
  
    // .................... ON-HOLD(DECLINED) STAGE MAIL ....................//
      const xEmail = user?.userEmail as string;
      const xTitle = `SureImports`;
      const xBodyTitle = `Special Admin Message`;
      const xBody1 = `Hello ` + user?.userFirstname + `,` +
  `<p>Find the admin message below for your order with ID :<b>`+pidOrder+`</b>. This is a special Admin Message.</p>
  <p>You may contact the admin fo further clarification.</p>
  <p>You may also Log into your SureImports account, go to the dashboard to view the specific order.</p>` +
  `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
      const xBody2 = ``;
      const xButtonTitle = '';
      const xButtonLink = '';
      await xMail({
        xEmail,
        xTitle,
        xBodyTitle,
        xBody1,
        xBody2,
        xButtonTitle,
        xButtonLink,
      });
      //success update
      return NextResponse.json(
        { statusx: 'SUCCESS_MESSAGE', message: 'Message has been successfuly sent!' },
        { status: 200 },
      );
  }




    // .................... TACKING NUMBER UPDATE ....................//
    if(newStatus == "tracking-number-update"){

        //CHECK IF USER PID AND CID EXISTS
        // const user = await prisma.users.findUnique({
        //   where: {
        //     pidUser: pidUser,
        //     //userEmail: email,
        //   },
        // });

        if(trackingCompany == '' || trackingNumber == '' || trackingLink == ''){
        return NextResponse.json(
          { statusx: 'EMPTY_TRACKING_DATA', message: 'Tracking details cannot be empty' },
          { status: 200 },
        );
      }


          //UPDATE SERVICE STATUS 
          const updatex = await prisma.orders.update({
            where: {  
                      pidOrder: pidOrder 
                  },
            data: {
              trackingCompany: trackingCompany,
              trackingNumber: trackingNumber,
              trackingLink: trackingLink,
              updatedAt: new Date(),
            },
          });

      const xEmail = user?.userEmail as string;
      const xTitle = `Order Tracking Number!`;
      const xBodyTitle = `Order Tracking Number`;
      const xBody1 = `Hello ` + user?.userFirstname + `,` +
      `<p>You can track your order with ID: <b>`+pidOrder+`</b> using Tracking Number: <b>`+trackingNumber+`</b> via <b>`+trackingCompany+`</b> Link : <a href="`+trackingLink+`"><b>Track Order</b></a>.</p>` +
      `<br /> Or you can copy and paste this link in your browser Link: .`+trackingLink+`<br />`+
      `<br /> Thank you.`+
      `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
      const xBody2 = ``;
      const xButtonTitle = '';
      const xButtonLink = '';
      await xMail({
        xEmail,
        xTitle,
        xBodyTitle,
        xBody1,
        xBody2,
        xButtonTitle,
        xButtonLink,
      });
      ////////////////////// SEND REGISTRATION EMAIL BLOCK ENDS //////////////////////
        //success update
        return NextResponse.json(
          { statusx: 'SUCCESS_TRACKING_NUMBER', message: 'Tracking Number has been successfully updated and sent to customer' },
          { status: 200 },
        );
      }






  const updatex = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM orders WHERE pidOrder=${pidOrder} FOR UPDATE`;
    if (!locked || locked.status !== recordStatus) throw new Error('Order changed. Refresh before trying again.');
    if(newStatus==='pay-for-shipping')await assertLegacyWarehouseGate(tx,'PROCUREMENT',pidOrder,'SHIPPING_PAYMENT');else if(newStatus==='ready-for-pickup')await assertLegacyWarehouseGate(tx,'PROCUREMENT',pidOrder,'READY');else if(newStatus==='completed')await assertLegacyWarehouseGate(tx,'PROCUREMENT',pidOrder,'COMPLETE');
    if(recordStatus==='approved'&&newStatus==='pay-for-shipping'&&await usesPurchasingWorkflow(tx,pidOrder)){const verified=await verifiedShippingActuals(tx,pidOrder);actualWeight=verified.billable;actualDomesticShippingCost=verified.domesticRmb;}
    if (POST_APPROVED_STAGES.includes(recordStatus) || POST_APPROVED_STAGES.includes(newStatus)) {
      await tx.$executeRaw`UPDATE orders SET cancellationLockedAt=COALESCE(cancellationLockedAt,NOW(3)) WHERE pidOrder=${pidOrder}`;
    }
    await tx.messages.create({
      data: {
        pidMessage,
        pidOrder,
        pidFrom: 'hello@sureimports.com',
        pidTo: user.userEmail,
        fullName: user.userFirstname,
        messageTitle: 'Admin Message: ' + newStatus.toUpperCase(),
        messageContent: message,
        messageStatus: 'unread',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    const updatedOrder = await tx.orders.update({
      where: { pidUser, pidOrder },
      data: { status: newStatus === 'revert_to_approved' ? 'approved' : newStatus, ...(recordStatus==='approved'&&newStatus==='pay-for-shipping'?{orderWeight:actualWeight,shippingCost1:actualDomesticShippingCost}:{}), updatedAt: new Date(), ...(newStatus==='approved' && !orderRecord.pidAdmin ? {pidAdmin:access.admin.pidUser,claimedAt:new Date()}: {}) },
    });

    await reconcileManualProcurementBankPayment(tx, {
      pidOrder,
      currentStatus: recordStatus,
      newStatus,
      pidUser,
      customerName: `${user.userFirstname || ''} ${user.userLastname || ''}`.trim(),
      customerEmail: user.userEmail,
    });

    if (newStatus === 'approved' || newStatus === 'revert_to_approved') await registerApprovedOrder(tx,pidOrder,access.admin.pidUser);
    await syncPurchasingStage(tx,pidOrder,newStatus,access.admin.pidUser);

    if (newStatus === 'completed') {
      await tx.$executeRaw`INSERT INTO procurement_review_emails (pidOrder,note) VALUES (${pidOrder},${message || null}) ON DUPLICATE KEY UPDATE pidOrder=VALUES(pidOrder)`;
    }
    return updatedOrder;
  });

    if (newStatus === 'approved') after(() => dispatchBuyerEmails(pidOrder));

    if (newStatus !== 'revert_to_approved') {
      await Promise.allSettled([
        sendApprovedWhatsAppStatusTemplate({
          requestId: pidOrder,
          serviceName: 'Buy from Chinese websites',
          businessName: 'Buy from Chinese websites',
          contactPersonFullName: user?.userFirstname || 'Customer',
          contactEmail: user?.userEmail || '',
          whatsappNumber: (user as any)?.userPhone || '',
          status: newStatus,
        }),
      ]);
    }




              
                
 //*************************************** MESSAGING BLOCK STARTS ***************************************//
    if(updatex) {
    //SEND EMAIL TO USER
  try {

            // .................... REVERT TO APPROVED (REVERT) STAGE ....................//
            if(newStatus == "revert_to_approved"){

              //success update
              return NextResponse.json(
                { statusx: 'REVERT_TO_APPROVED', message: 'Order has been successfully reverted to Approved Stage.' },
                { status: 200 },
              );
              }



              // .................... ON-HOLD(DECLINED) STAGE MAIL ....................//
              if(newStatus == "on-hold"){
              const xEmail = user?.userEmail as string;
              const xTitle = `Order is Declined`;
              const xBodyTitle = `Order has been placed On-Hold`;
              const xBody1 = `Hello ` + user?.userFirstname + `,` +
          `<p>Unfortunately, your order with ID :<b>`+pidOrder+`</b> has been <b>Declined and Placed On-Hold</b>.</p>
          <p>You will have to review and update this order.</p>
          <p>Log into your SureImports account, go to <b>On-Hold Orders</b> to view this order.</p>` +
          `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
              const xBody2 = ``;
              const xButtonTitle = '';
              const xButtonLink = '';
              await xMail({
                xEmail,
                xTitle,
                xBodyTitle,
                xBody1,
                xBody2,
                xButtonTitle,
                xButtonLink,
              });
              //success update
              return NextResponse.json(
                { statusx: 'SUCCESS', message: 'Order has been successfully moved to Pending.' },
                { status: 200 },
              );
              }





    
            // .................... SAVED STAGE MAIL ....................//
            if(newStatus == "saved"){
              const xEmail = user?.userEmail as string;
              const xTitle = `Order is Ready for PickUp`;
              const xBodyTitle = `Order is now Ready for PickUp`;
              const xBody1 = `Hello ` + user?.userFirstname + `,` +
              `<p>Unfortunately Your Bank Payment for order with ID :<b>`+pidOrder+`</b> has been declined, the order has been sent back to <b>Saved Stage</b> awaiting your review.</p>
              <p>You may be required to confirm this payment transaction with your processing bank.</p>
              <p>Log into your SureImports account, go back to <b>Saved Orders</b> to view this order.</p>` +
              `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
              const xBody2 = ``;
              const xButtonTitle = '';
              const xButtonLink = '';
              await xMail({
                xEmail,
                xTitle,
                xBodyTitle,
                xBody1,
                xBody2,
                xButtonTitle,
                xButtonLink,
              });
                //success update
                return NextResponse.json(
                  { statusx: 'SUCCESS', message: 'Order has been successfully moved to Cancelled Order.' },
                  { status: 200 },
                );
              }






        // .................... APPROVED STAGE MAIL ....................//
        if(newStatus == "approved"){
            const xEmail = user?.userEmail as string;
            const xTitle = `Order is Approved`;
            const xBodyTitle = `Order has been Approved`;
            const xBody1 = `Hello ` + user?.userFirstname + `,` +
            `<p>Congratulations!</p>

            <p>We have concluded our first level checks of your order with ID :<b>`+pidOrder+`</b> and have approved it for purchase by our procurement agents in China.</p>
            
            <p>
            While we do our best to deliver every order within the time frame stated on our website, kindly note that a few things could cause delays:</p><br>
            
            <p><strong>(1) The actual availability of what you have ordered</strong></p>
            <div>Some suppliers do not always have what they say they have. This could lead to delays as we either wait for them or have to cancel an order.</div>
            
            <p><strong>(2) The sheer distance between the suppliers and our office in Guangzhou</strong></p>
            <div>The farther a supplier is from us, the longer it takes for goods sent to us to arrive.</div>
            
            <p><strong>(3) The number of products in this order</strong></p>
            <div>If this order has multiple products, note that some suppliers may not ship out to us as fast as others. We will have to wait for all your orders to arrive.</div>
            
            <p><strong>(4) 
            If we do not find exactly what you have ordered</strong></p>
            <div> The supplier may not have the exact colours you ordered, we will have to communicate this to you. To ensure a smooth and timely resolution of this kind of issues, please, check your email often and respond to issues as fast they arise. Keep your phone lines open for our calls should we decide to follow up with a call. </div>
            
            <p>
            Apart from the above, we expect to deliver within the timeline we have given. </p>` +
            
            `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
            const xBody2 = ``;
            const xButtonTitle = '';
            const xButtonLink = '';
            await xMail({
              xEmail,
              xTitle,
              xBodyTitle,
              xBody1,
              xBody2,
              xButtonTitle,
              xButtonLink,
            });
              //success update
              return NextResponse.json(
                { statusx: 'SUCCESS', message: 'Order has been successfully moved to Approved.' },
                { status: 200 },
              );
            }






    // .................... PENDING STAGE MAIL ....................//
    if(newStatus == "pending"){

          const preserveServerSnapshot =
            recordStatus === 'bank-pending-saved-orders' &&
            orderRecord.shippingPricingVersion === 2;

          //UPDATE AND BAKE ORDER DETAILS
          const updatex = await prisma.orders.update({
            where: {  
                      pidUser: pidUser, 
                      pidOrder: pidOrder 
                  },
            data: {
                      orderShippingCost: preserveServerSnapshot ? undefined : orderShippingCost,
                      orderTotalCost: preserveServerSnapshot ? undefined : orderTotalCost,
                      vat: preserveServerSnapshot ? undefined : vat,
                      serviceCharge: preserveServerSnapshot ? undefined : serviceCharge,
                      exchangeRate1: preserveServerSnapshot ? undefined : exchangeRate1,
                      exchangeRate2: preserveServerSnapshot ? undefined : exchangeRate2,
                      exchangeRate3: preserveServerSnapshot ? undefined : exchangeRate3,
                      productPricingVersion: recordStatus === 'on-hold' ? 2 : undefined,
                      orderWeight: preserveServerSnapshot ? undefined : actualWeight,
                      shippingCost1: preserveServerSnapshot ? undefined : actualDomesticShippingCost,
                      updatedAt: new Date(),
            },
          });

          const xEmail = user?.userEmail as string;
          const xTitle = `Payment Verified`;
          const xBodyTitle = `Order moved to Pending`;
          const xBody1 = `Hello ` + user?.userFirstname + `,` +
          `<p>Congratulations! Your Bank Payment for order with ID: <b>`+pidOrder+`</b> has been verified and confirmed, the order is now in <b>Pending Stage</b> awaiting approval.</p>
          <p>Log into your SureImports account, go to <b>Pending Stage</b> to view this order.</p>` +
          `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
          const xBody2 = ``;
          const xButtonTitle = '';
          const xButtonLink = '';
          await xMail({
            xEmail,
            xTitle,
            xBodyTitle,
            xBody1,
            xBody2,
            xButtonTitle,
            xButtonLink,
          });

        //success update
        return NextResponse.json(
          { statusx: 'SUCCESS', message: 'Order has been successfully moved to Pay for Shipping.' },
          { status: 200 },
        );
      }







    // .................... PAY FOR SHIPPING STAGE MAIL ....................//
    if(newStatus == "pay-for-shipping"){

        //UPDATE AND BAKE ORDER DETAILS
        const updatex = await prisma.orders.update({
          where: {  
                    pidUser: pidUser, 
                    pidOrder: pidOrder 
                },
          data: {
                    // orderShippingCost: orderShippingCost,
                    // orderTotalCost: orderTotalCost,
                    // vat: vat,
                    // serviceCharge: serviceCharge,
                    // exchangeRate1: exchangeRate1,
                    // exchangeRate2: exchangeRate2,
                    // exchangeRate3: exchangeRate3,
                    orderWeight: actualWeight,
                    shippingCost1: actualDomesticShippingCost,
                    updatedAt: new Date(),
          },
        });

        if(updatex){
          //SEND EMAIL TO USER
        const xEmail = user?.userEmail as string;
        const xTitle = `Pay for Shipping`;
        const xBodyTitle = `Pay for Order Shippment`;
        const xBody1 = `Hello ` + user?.userFirstname + `,` +
        `<p>Your order with ID :<b>`+pidOrder+`</b> has been cleared for <b>Shipping Payment</b>.</p>
        <p>Your updated shipping cost has been calculated for payment.</p>
        <p>Log into your SureImports account, go to <b>Pay for Shipping</b> to view this order.</p>` +
        `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
        const xBody2 = ``;
        const xButtonTitle = '';
        const xButtonLink = '';
        await xMail({
          xEmail,
          xTitle,
          xBodyTitle,
          xBody1,
          xBody2,
          xButtonTitle,
          xButtonLink,
        });
          //success update
          return NextResponse.json(
            { statusx: 'SUCCESS', message: 'Order has been successfully moved to Pay for Shipping.' },
            { status: 200 },
          );
        }else{
          //success update
          return NextResponse.json(
            { statusx: 'ACTION_FAILED', message: 'Action Failed! You may need to try again, or contact the Admin.' },
            { status: 401 },
          );
        }


        }







    // .................... IN-TRANSIT STAGE MAIL ....................//
    if(newStatus == "in-transit"){
        const xEmail = user?.userEmail as string;
        const xTitle = `Order In-Transit`;
        const xBodyTitle = `Order now In-Transit`;
        const xBody1 = `Hello ` + user?.userFirstname + `,` +
        `<p>Congratulations!, Your Bank Payment for order with ID :<b>`+pidOrder+`</b> has been verified and confirmed, the order is now <b>In-Transit </b>.</p>
        <p>Log into your SureImports account to view this order and its progress.</p>` +
        `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
        const xBody2 = ``;
        const xButtonTitle = '';
        const xButtonLink = '';
        await xMail({
          xEmail,
          xTitle,
          xBodyTitle,
          xBody1,
          xBody2,
          xButtonTitle,
          xButtonLink,
        });
          //success update
          return NextResponse.json(
            { statusx: 'SUCCESS', message: 'Order has been successfully moved to In-Transit.' },
            { status: 200 },
          );
        }







            // .................... READY FOR PICKUP STAGE MAIL ....................//
            if(newStatus == "ready-for-pickup"){
                const xEmail = user?.userEmail as string;
                const xTitle = `Order is Ready for PickUp`;
                const xBodyTitle = `Order is now Ready for PickUp`;
                const xBody1 = `Hello ` + user?.userFirstname + `,` +
                `<p>Congratulations!, your order with ID :<b>`+pidOrder+`</b> is now <b>ready for Pickup</b>.</p>
                <p>Log into your SureImports account, go to <b>ready for Pickup</b> to view this order.</p>` +
                `<br><b> - The SureImports Order Review Team</b><br>`+
                `<br /><br /> <b>::::: Admin Message :::::</b><br />`+ (message != ''  ? message : 'No message available.');
                const xBody2 = ``;
                const xButtonTitle = '';
                const xButtonLink = '';
                await xMail({
                  xEmail,
                  xTitle,
                  xBodyTitle,
                  xBody1,
                  xBody2,
                  xButtonTitle,
                  xButtonLink,
                });
                  //success update
                  return NextResponse.json(
                    { statusx: 'SUCCESS', message: 'Order has been successfully moved to Ready for Pickup.' },
                    { status: 200 },
                  );
                }







            // .................... COMPLETED STAGE MAIL ....................//
            if(newStatus == "completed"){
                // Completion and the notification job were committed atomically above.
                // Delivery failure must not make a successfully completed order look failed.
                try { await dispatchProcurementReviewEmails(pidOrder); }
                catch (error) { console.error('Completion email remains queued', error); }
                  //success update
                  return NextResponse.json(
                    { statusx: 'SUCCESS', message: 'Order has been successfully moved to Completed.' },
                    { status: 200 },
                  );
                }







        } catch (error) {
                //success update
                return NextResponse.json(
                  { statusx: 'ACTION_FAILED', message: 'Action Failed! You may need to try again, or contact the Admin. Error MSG:'+error },
                  { status: 401 },
                );
        }


  } else {
          //success update
          return NextResponse.json(
            { statusx: 'ACTION_FAILED', message: 'Action Failed! You may need to try again, or contact the Admin.' },
            { status: 401 },
          );
  }

  //END
}

export const POST = withAdminActivity('/api/status-processing/procurement', activityPOST);

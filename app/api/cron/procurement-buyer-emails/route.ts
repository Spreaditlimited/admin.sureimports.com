import { dispatchBuyerEmails } from "@/lib/procurement/buyer-email";
export const maxDuration = 120;
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  )
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  return Response.json(await dispatchBuyerEmails());
}

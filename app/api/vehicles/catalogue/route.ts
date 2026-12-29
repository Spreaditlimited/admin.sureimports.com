import { withAdminActivity } from "@/lib/activity/route";
import {
  parseListingContent,
  saveListingContent,
} from "@/lib/commerce-content/listing-store";
import { listingKey } from "@/lib/commerce-content/listing";
import { ContentConflict } from "@/lib/commerce-content/store";
import { getPlanSettings } from "@/lib/vehicles/plans";
import { prisma } from "@/lib/prisma";
import { vehicleAdmin } from "@/lib/vehicles/access";
import { vehicleCatalogue, vehicleRates } from "@/lib/vehicles/data";
import { sameOrigin, inputText } from "@/lib/vehicles/http";
import {
  vehicleVideoUrl,
  validVehicleOptional,
  validVehiclePricingRates,
  validVehicleShippingRate,
  vehicleShippingVariant,
  type VehicleModel,
} from "@/lib/vehicles/policy";
import seeds from "@/lib/vehicles/catalogue.json";

export async function GET() {
  if (!(await vehicleAdmin()))
    return Response.json({ message: "Access denied" }, { status: 403 });
  const [models, rates] = await Promise.all([
    vehicleCatalogue(),
    vehicleRates(),
  ]);
  return Response.json(
    {
      models,
      rates,
      planSettings: await getPlanSettings(),
      canEditPricing: !!(await vehicleAdmin(true, true)),
      canEditCatalogue: !!(await vehicleAdmin(true)),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
async function activityPOST(request: Request) {
  const admin = await vehicleAdmin(true);
  if (!admin)
    return Response.json({ message: "Access denied" }, { status: 403 });
  try {
    sameOrigin(request);
    const body = await request.json();
    if (body.action === "import") {
      await prisma.$transaction(
        async (tx) => {
          for (const model of seeds) {
            const existing = await tx.vehicle_models.findUnique({
              where: { slug: model.slug },
            });
            if (!existing) {
              await tx.vehicle_models.create({
                data: { ...model, updatedBy: admin.pidUser },
              });
            }
          }
        },
        { timeout: 30000 },
      );
      return Response.json({ ok: true });
    }
    const listingContent = parseListingContent(body.listingContent);
    const m = body.model as VehicleModel;
    const slug = inputText(m.slug, "slug", 100);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
      throw new Error("Use a lowercase URL slug.");
    const name = inputText(m.name, "model name", 160);
    const category = inputText(m.category, "category", 60);
    const description = inputText(m.description, "description", 5000);
    if (!["Electric", "Hybrid", "Petrol", "Diesel"].includes(m.powertrain))
      throw new Error("Choose a supported powertrain.");
    if (
      !Array.isArray(m.variants) ||
      !m.variants.length ||
      m.variants.length > 100
    )
      throw new Error("Add between 1 and 100 configurations.");
    if (new Set(m.variants.map((v) => v.id)).size !== m.variants.length)
      throw new Error("Configuration IDs must be unique.");
    const variants = m.variants.map((input) => {
      if (
        input.shippingClass !== undefined &&
        !["electric", "conventional"].includes(input.shippingClass)
      )
        throw Error("Choose an electric or conventional shipping class.");
      if (
        input.shippingEstimateNgn !== undefined &&
        !validVehicleShippingRate(input.shippingEstimateNgn)
      )
        throw Error(
          "Enter a positive agreed shipping estimate with up to two decimal places.",
        );
      const v = {
        ...input,
        manufacturerUsd: input.manufacturerUsd ?? null,
        manufacturerUsdMax: input.manufacturerUsdMax ?? null,
      };
      if (v.priceCurrency && !["USD", "RMB"].includes(v.priceCurrency))
        throw new Error("Choose RMB or USD for the supplier currency.");
      if (
        v.manufacturerUsdMax !== null &&
        (v.manufacturerUsd === null || v.manufacturerUsdMax < v.manufacturerUsd)
      )
        throw new Error(
          "The upper USD price must be at least the lower price.",
        );
      if (
        v.referenceOnly &&
        (v.priceCurrency !== "USD" ||
          !v.manufacturerUsd ||
          !v.manufacturerUsdMax)
      )
        throw new Error("Reference ranges require both USD prices.");
      if (v.referenceOnly && v.priceConfirmed)
        throw new Error(
          "Confirm an exact configuration price before marking the price confirmed.",
        );
      if (v.dimensionsSource) {
        try {
          if (new URL(v.dimensionsSource).protocol !== "https:")
            throw new Error();
        } catch {
          throw new Error("Dimension sources must be valid HTTPS links.");
        }
      }
      if (
        v.pricingRates !== undefined &&
        !validVehiclePricingRates(v.pricingRates)
      )
        throw Error(
          "Provide valid markup, RMB exchange rate and shipping per CBM for this configuration.",
        );
      if (
        v.optionals !== undefined &&
        (!Array.isArray(v.optionals) ||
          v.optionals.length > 30 ||
          !v.optionals.every(validVehicleOptional) ||
          new Set(v.optionals.map((o) => o.id)).size !== v.optionals.length)
      )
        throw Error(
          "Provide valid, uniquely named optional extras with supplier currency and confirmed prices where available.",
        );
      inputText(v.id, "configuration ID", 100);
      inputText(v.name, "configuration name", 160);
      for (const key of [
        "manufacturerRmb",
        "manufacturerUsd",
        "manufacturerUsdMax",
        "lengthMm",
        "widthMm",
        "heightMm",
        "batteryKwh",
        "rangeKm",
        "seats",
        "cargoM3",
      ] as const)
        if (
          v[key] !== null &&
          (typeof v[key] !== "number" ||
            !Number.isFinite(v[key]) ||
            v[key]! <= 0 ||
            v[key]! > 10000000)
        )
          throw new Error(`Invalid ${key} for ${v.name}.`);
      if (
        v.priceConfirmed &&
        !(v.priceCurrency === "USD" ? v.manufacturerUsd : v.manufacturerRmb)
      )
        throw new Error(
          `Add a manufacturer price before confirming ${v.name}.`,
        );
      if (
        v.specificationsConfirmed &&
        (!v.lengthMm || !v.widthMm || !v.heightMm)
      )
        throw new Error(`Exterior dimensions are required for ${v.name}.`);
      return {
        ...(v.pricingRates
          ? {
              pricingRates: {
                markupPercent: v.pricingRates.markupPercent,
                ngnPerRmb: v.pricingRates.ngnPerRmb,
                ngnPerCbm: v.pricingRates.ngnPerCbm,
                ...(v.pricingRates.ngnPerUsd !== undefined
                  ? { ngnPerUsd: v.pricingRates.ngnPerUsd }
                  : {}),
              },
            }
          : {}),
        ...(v.optionals
          ? {
              optionals: v.optionals.map((o) => ({
                id: o.id,
                name: o.name.trim(),
                description: o.description?.trim() || "",
                supplierPrice: o.supplierPrice,
                currency: o.currency,
                priceConfirmed: o.priceConfirmed,
              })),
            }
          : {}),
        shippingClass: vehicleShippingVariant(v, m.powertrain).shippingClass,
        ...(v.shippingEstimateNgn === undefined
          ? {}
          : { shippingEstimateNgn: v.shippingEstimateNgn }),
        id: v.id,
        name: v.name,
        manufacturerRmb: v.manufacturerRmb,
        priceCurrency: v.priceCurrency || "RMB",
        manufacturerUsd: v.manufacturerUsd,
        manufacturerUsdMax: v.manufacturerUsdMax,
        referenceOnly: v.referenceOnly === true,
        dimensionsSource: inputText(
          v.dimensionsSource || "",
          "dimensions source",
          500,
          false,
        ),
        dimensionsNote: inputText(
          v.dimensionsNote || "",
          "dimensions note",
          1000,
          false,
        ),
        lengthMm: v.lengthMm,
        widthMm: v.widthMm,
        heightMm: v.heightMm,
        batteryKwh: v.batteryKwh,
        rangeKm: v.rangeKm,
        seats: v.seats,
        cargoM3: v.cargoM3,
        rangeStandard: inputText(
          v.rangeStandard || "",
          "range standard",
          80,
          false,
        ),
        source: inputText(v.source || "", "source", 500, false),
        priceConfirmed: v.priceConfirmed === true,
        specificationsConfirmed: v.specificationsConfirmed === true,
      };
    });
    if (
      !Array.isArray(m.images) ||
      m.images.length > 30 ||
      !m.images.every(
        (u) =>
          typeof u === "string" && /^https:\/\/res\.cloudinary\.com\//.test(u),
      )
    )
      throw new Error("Use Cloudinary image URLs or upload photos here.");
    if (
      !Array.isArray(m.youtubeUrls) ||
      m.youtubeUrls.length > 10 ||
      !m.youtubeUrls.every((u) => typeof u === "string" && vehicleVideoUrl(u))
    )
      throw new Error(
        "Enter valid YouTube links or Cloudinary MP4 video URLs.",
      );
    const data = {
      name,
      category,
      description,
      powertrain: m.powertrain,
      images: m.images,
      youtubeUrls: m.youtubeUrls,
      variants,
      published: m.published === true,
      updatedBy: admin.pidUser,
    };
    const canEditPricing = !!(await vehicleAdmin(true, true));
    await prisma.$transaction(async (tx) => {
      const existing = await tx.vehicle_models.findUnique({
        where: { slug },
        select: {
          slug: true,
          updatedAt: true,
          variants: true,
          powertrain: true,
        },
      });
      if (!canEditPricing) {
        const prior = (existing?.variants ||
          []) as unknown as VehicleModel["variants"];
        const allIds = new Set([
          ...prior.map((v) => v.id),
          ...variants.map((v) => v.id),
        ]);
        const normalized = (value: unknown) =>
          value
            ? JSON.stringify(
                Object.entries(value as Record<string, unknown>).sort(
                  ([a], [b]) => a.localeCompare(b),
                ),
              )
            : "";
        const normalizedExtras = (
          value: VehicleModel["variants"][number]["optionals"],
        ) =>
          JSON.stringify(
            (value || []).map((o) => ({
              id: o.id,
              name: o.name.trim(),
              description: o.description?.trim() || "",
              supplierPrice: o.supplierPrice,
              currency: o.currency,
              priceConfirmed: o.priceConfirmed,
            })),
          );
        for (const id of allIds) {
          if (
            (prior.find((v) => v.id === id)?.shippingEstimateNgn ?? null) !==
              (variants.find((v) => v.id === id)?.shippingEstimateNgn ??
                null) ||
            vehicleShippingVariant(
              prior.find((v) => v.id === id) || ({} as any),
              existing?.powertrain ?? m.powertrain,
            ).shippingClass !==
              (variants.find((v) => v.id === id)?.shippingClass ??
                vehicleShippingVariant({} as any, m.powertrain)
                  .shippingClass) ||
            normalized(prior.find((v) => v.id === id)?.pricingRates) !==
              normalized(variants.find((v) => v.id === id)?.pricingRates) ||
            normalizedExtras(prior.find((v) => v.id === id)?.optionals) !==
              normalizedExtras(variants.find((v) => v.id === id)?.optionals)
          )
            return Promise.reject(
              new Error(
                "Pricing access is required to change configuration rates or optional extras.",
              ),
            );
        }
      }
      if (body.originalSlug !== null && body.originalSlug !== slug)
        throw Error("Vehicle URLs cannot be changed in the listing editor.");
      if (body.originalSlug === null && existing)
        throw new ContentConflict(
          "This URL already belongs to a vehicle. Choose a unique URL.",
        );
      if (body.originalSlug !== null && !existing)
        throw new ContentConflict(
          "This vehicle no longer exists. Reload before saving.",
        );
      if (!existing && !listingContent.data.body.trim())
        throw Error("Provide a buying guide for the new vehicle listing.");
      if (existing) {
        if (
          typeof body.originalUpdatedAt !== "string" ||
          new Date(body.originalUpdatedAt).getTime() !==
            existing.updatedAt.getTime()
        )
          throw new ContentConflict(
            "This vehicle was updated elsewhere. Reload it before saving.",
          );
        const updated = await tx.vehicle_models.updateMany({
          where: { slug, updatedAt: existing.updatedAt },
          data,
        });
        if (updated.count !== 1)
          throw new ContentConflict(
            "This vehicle changed while saving. Reload before trying again.",
          );
      } else await tx.vehicle_models.create({ data: { slug, ...data } });
      await saveListingContent(
        tx,
        listingKey("vehicle", slug),
        listingContent,
        admin.pidUser,
      );
    });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof ContentConflict
            ? e.message
            : (e as { code?: string }).code
              ? "The listing could not be saved. Reload and retry."
              : (e as Error).message,
      },
      {
        status:
          e instanceof ContentConflict ||
          (e as { code?: string }).code === "P2002"
            ? 409
            : 400,
      },
    );
  }
}

export const POST = withAdminActivity("/api/vehicles/catalogue", activityPOST);

import sharp from "sharp";
import { groupBuyAccess } from "@/lib/group-buy/access";
import { validPublicFormOrigin } from "@/lib/security/publicFormOrigin";
import { uploadBufferToCloudinary } from "@/lib/cloudinary/upload";
import { withAdminActivity } from "@/lib/activity/route";
async function upload(request: Request) {
  const access = await groupBuyAccess(true);
  if (!access.ok) return access.response;
  if (!request.headers.get("origin") || !validPublicFormOrigin(request))
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    if (Number(request.headers.get("content-length")) > 4 * 1024 * 1024)
      throw Error("Choose an image up to 3 MB.");
    const file = (await request.formData()).get("image");
    if (!(file instanceof File) || !file.size || file.size > 3 * 1024 * 1024)
      throw Error("Choose a JPG, PNG or WebP image up to 3 MB.");
    const image = sharp(Buffer.from(await file.arrayBuffer()), {
      limitInputPixels: 40000000,
    });
    if (
      !["jpeg", "png", "webp"].includes((await image.metadata()).format || "")
    )
      throw Error("Unsupported image.");
    const bytes = await image
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer();
    const result = await uploadBufferToCloudinary(bytes, {
      folder: "sureimports/group-buy",
      resourceType: "image",
      uniqueFilename: true,
    });
    return Response.json({ url: result.url });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
export const POST = withAdminActivity("/api/group-buy/media", upload);

import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { getCloudinary } from "@/lib/cloudinary/config";
import nccLicence from "@/config/ncc-licence.json";
import { withAdminActivity } from "@/lib/activity/route";
import { createHash } from "node:crypto";
async function certificate() {
  const access = await requireAdminServiceAccess("system_settings", "view");
  if (!access.ok) return access.response;
  try {
    const c = getCloudinary();
    const url = c.utils.private_download_url(
      nccLicence.certificate.publicId,
      "",
      {
        resource_type: "raw",
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 120,
        attachment: false,
      },
    );
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error("Certificate fetch failed");
    const pdf = Buffer.from(await response.arrayBuffer());
    if (
      pdf.length !== nccLicence.certificate.bytes ||
      createHash("sha256").update(pdf).digest("hex") !==
        nccLicence.certificate.sha256
    )
      throw Error("Certificate verification failed");
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'inline; filename="Sure-Importers-NCC-Class-Licence.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "frame-ancestors 'self'",
      },
    });
  } catch {
    return Response.json(
      {
        message:
          "The certificate could not be loaded. Please try again shortly.",
      },
      { status: 503 },
    );
  }
}
export const GET = withAdminActivity(
  "/api/admin/licence/certificate",
  certificate,
);

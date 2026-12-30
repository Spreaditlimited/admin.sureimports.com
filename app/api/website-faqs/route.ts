import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { prisma } from "@/lib/prisma";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
import { faqStore, FaqConflict } from "@/lib/faqs/store";
import { FAQ_BODY_LIMIT, FaqInputError, faqCount } from "@/lib/faqs/policy";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET() {
  const access = await requireAdminServiceAccess("website_faqs", "view");
  if (!access.ok) return access.response;
  try {
    const [snapshot, edit] = await Promise.all([
      faqStore(prisma).read(),
      requireAdminServiceAccess("website_faqs", "edit"),
    ]);
    return Response.json({ ...snapshot, canEdit: edit.ok }, { headers });
  } catch {
    return Response.json(
      {
        message:
          "FAQ content is unavailable. Check that the database setup has been completed.",
      },
      { status: 503, headers },
    );
  }
}
async function readInput(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new FaqInputError("Send the FAQ changes.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > FAQ_BODY_LIMIT) {
        await reader.cancel();
        throw new FaqInputError("The FAQ library is too large.", 413);
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new FaqInputError("Send valid FAQ content.");
  }
}
async function activityPUT(request: Request) {
  const access = await requireAdminServiceAccess("website_faqs", "edit");
  if (!access.ok) return access.response;
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return Response.json(
      { message: "Save FAQs from the admin dashboard." },
      { status: 403, headers },
    );
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return Response.json({ message: "Use JSON." }, { status: 415, headers });
  try {
    const input = await readInput(request);
    const saved = await faqStore(prisma).save(
      input.document,
      input.revision,
      input.action,
      access.admin.pidUser,
    );
    describeActivity({
      action:
        input.action === "publish"
          ? "Published website FAQs"
          : "Saved FAQ draft",
      revision: saved.revision,
      visibleAnswers: faqCount(saved.draft),
      groups: saved.draft.sections.length,
    });
    return Response.json(
      {
        ...saved,
        message:
          input.action === "publish"
            ? "Published. The website updates within about a minute."
            : "Draft saved. The public answers have not changed.",
      },
      { headers },
    );
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof FaqInputError || error instanceof FaqConflict
            ? error.message
            : "Could not save FAQs. No changes were applied.",
      },
      {
        status:
          error instanceof FaqInputError
            ? error.status
            : error instanceof FaqConflict
              ? 409
              : 503,
        headers,
      },
    );
  }
}
export const PUT = withAdminActivity("/api/website-faqs", activityPUT);

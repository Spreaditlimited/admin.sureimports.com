import fs from "node:fs";
import path from "node:path";
/** Clearly label the isolated development database; never expose connection details. */
export function reportingPreview() {
  if (process.env.NODE_ENV === "production") return null;
  try {
    const url = new URL(process.env.DATABASE_URL || "");
    if (
      !["localhost", "127.0.0.1"].includes(url.hostname) ||
      url.port !== "13317" ||
      url.pathname !== "/sureimports_cms_preview"
    )
      return null;
    let snapshotAt: string | null = null;
    try {
      const record = JSON.parse(
        fs.readFileSync(
          path.join(
            process.cwd(),
            "deliverables/payment-reporting/snapshot.json",
          ),
          "utf8",
        ),
      );
      if (
        typeof record.snapshotAt === "string" &&
        Number.isFinite(Date.parse(record.snapshotAt))
      )
        snapshotAt = record.snapshotAt;
    } catch {}
    return { snapshotAt };
  } catch {
    return null;
  }
}

import { requireAdmin } from "@/app/api/invoicing/_lib/invoicing";
import { withAdminActivity } from "./route";
import { requestActivityDetails } from "./policy";
export async function runAdminAction<T>(
  route: string,
  input: Record<string, unknown>,
  work: () => Promise<T>,
): Promise<T> {
  if (!(await requireAdmin()))
    throw new Error("Sign in with an authorised admin account.");
  const metadata: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value instanceof FormData) {
      const fields = Object.fromEntries(
        [...value.entries()].filter(([, v]) => typeof v === "string"),
      );
      Object.assign(metadata, requestActivityDetails(fields));
    } else if (value && typeof value === "object")
      Object.assign(metadata, requestActivityDetails(value));
    else Object.assign(metadata, requestActivityDetails({ [key]: value }));
  }
  const execute = withAdminActivity(route, async (_request: Request) => work());
  const result = await execute(
    new Request(`http://admin.internal${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(metadata),
    }),
  );
  if (result instanceof Response)
    throw new Error(
      "Activity recording is unavailable. No action was started; please retry shortly.",
    );
  return result;
}

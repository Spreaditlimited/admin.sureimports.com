import React from "react";
import Link from "next/link";
import { adminButtons } from "@/lib/ui/admin-buttons";
interface Props {
  label1?: string;
  label2?: string;
  redirect?: any;
  name?: string;
  id?: string;
  classx?: string;
}

const RadButtonSpecial: React.FC<Props> = ({
  label1,
  label2,
  redirect,
  name,
  id,
  classx,
}) => (
  <div className="mt-6 flex flex-wrap items-center gap-3">
    <button
      type="submit"
      name={name}
      id={id}
      className={`${adminButtons.primary} ${classx || ""}`}
    >
      {label1}
    </button>
    <Link href={redirect} className={adminButtons.outline}>
      {label2}
    </Link>
  </div>
);
export default RadButtonSpecial;

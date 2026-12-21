import React from "react";
import Link from "next/link";
import { adminButtons } from "@/lib/ui/admin-buttons";
interface Props {
  label: string;
  link?: any;
  name?: string;
  id?: string;
  classx?: string;
  reacticon?: any;
  value?: string;
  onClick?: (e: any) => void;
  onChange?: (e: any) => void;
}

const RadLinkButton: React.FC<Props> = ({
  label,
  link,
  name,
  id,
  classx,
  reacticon,
  onClick,
}) => (
  <Link
    href={link}
    id={id}
    onClick={onClick}
    className={`${adminButtons.primary} ${classx || ""}`}
  >
    <span aria-hidden="true" className="text-lg">
      {reacticon}
    </span>
    {label}
  </Link>
);
export default RadLinkButton;

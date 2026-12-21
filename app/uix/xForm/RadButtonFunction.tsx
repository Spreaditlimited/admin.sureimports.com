import React from "react";
import { adminButtons } from "@/lib/ui/admin-buttons";

interface Props {
  label: string;
  name?: string;
  id?: string;
  reacticon?: any;
  classx?: string;
  icon?: string;
  value?: string;
  onClick?: (e: any) => void;
  onChange?: (e: any) => void;
}

const RadButton: React.FC<Props> = ({
  label,
  name,
  id,
  classx,
  value,
  onClick,
  onChange,
  reacticon,
}) => (
  <button
    type="button"
    name={name}
    id={id}
    value={value}
    onClick={onClick}
    onChange={onChange}
    className={`${adminButtons.primary} ${classx || ""}`}
  >
    <span aria-hidden="true" className="text-lg">
      {reacticon}
    </span>
    {label}
  </button>
);
export default RadButton;

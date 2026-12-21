import React from "react";
import { adminButtons } from "@/lib/ui/admin-buttons";

interface Props {
  label: string;
  name?: string;
  id?: string;
  classx?: string;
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
}) => (
  <button
    type="submit"
    name={name}
    id={id}
    value={value}
    onClick={onClick}
    onChange={onChange}
    className={`${adminButtons.primary} ${classx || ""}`}
  >
    {label}
  </button>
);
export default RadButton;

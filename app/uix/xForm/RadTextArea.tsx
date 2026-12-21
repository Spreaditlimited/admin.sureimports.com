import React from "react";

interface Props {
  label: string;
  name: string;
  id: string;
  rows?: number;
  defaultValue?: any;
  placeholder?: string;
  hint?: string;
  classx?: string;
  errorx?: any;
  value?: any;
  disable?: boolean;
  onClick?: (e: any) => void;
  onChange?: (e: any) => void;
}

const RadTextArea: React.FC<Props> = ({
  label,
  name,
  id,
  rows,
  defaultValue,
  placeholder,
  hint,
  classx,
  errorx,
  value,
  disable,
  onClick,
  onChange,
}) => {
  const classprops =
    "pl-3 block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset sm:text-sm sm:leading-6 ";
  return (
    <>
      {/* TEXT AREA INPUT */}
      <div className="mb-4">
        <label
          htmlFor={id}
          className="mb-2 block text-sm font-medium text-foreground"
        >
          {label}
        </label>
        <textarea
          id={id}
          name={name}
          rows={rows}
          defaultValue={defaultValue}
          placeholder={placeholder}
          value={value}
          onClick={onClick}
          onChange={onChange}
          disabled={disable}
          className={`min-h-28 w-full border border-input bg-background px-3 py-2 text-base disabled:cursor-not-allowed disabled:opacity-50 ${classx || ""}`}
        />
        <p className="mt-3 text-sm leading-6 text-gray-600">{hint}</p>
        <div id="answer-error" aria-live="polite" aria-atomic="true">
          <p className="mt-2 text-sm text-red-500">{errorx}</p>
        </div>
      </div>
    </>
  );
};

export default RadTextArea;

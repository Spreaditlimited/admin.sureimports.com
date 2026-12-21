import React from "react";

interface Props {
  label: string;
  name: string;
  id: string;
  defaultValue?: any;
  reacticon?: any;
  autoComplete?: string;
  placeholder?: string;
  classx?: string;
  errorx?: any;
  disable?: boolean;
  value?: string;
  onClick?: (e: any) => void;
  onChange?: (e: any) => void;
}

const RadText: React.FC<Props> = ({
  label,
  name,
  id,
  defaultValue,
  reacticon,
  autoComplete,
  placeholder,
  classx,
  errorx,
  disable,
  value,
  onClick,
  onChange,
  ...props
}) => {
  const classprops =
    "flex rounded-md shadow-sm ring-1 ring-inset ring-gray-300 focus-within:ring-2 focus-within:ring-inset sm:max-w-md ";

  return (
    <>
      {/* TEXT INPUT */}
      <div className="">
        <label
          htmlFor={id}
          className="mb-2 block text-sm font-medium text-foreground"
        >
          {label}
        </label>
        {reacticon && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute ml-3 mt-3 text-xl text-muted-foreground"
          >
            {reacticon}
          </span>
        )}
        <input
          type="text"
          name={name}
          id={id}
          defaultValue={defaultValue}
          autoComplete={autoComplete}
          placeholder={placeholder}
          value={value}
          onClick={onClick}
          onChange={onChange}
          className={`h-[46px] w-full border border-input bg-background py-2 pr-3 text-base disabled:cursor-not-allowed disabled:opacity-50 ${reacticon ? "pl-11" : "pl-3"} ${classx || ""}`}
          disabled={disable}
          {...props}
        />
        <div id="question-error" aria-live="polite" aria-atomic="true">
          <p className="mt-2 text-sm text-red-500">{errorx}</p>
        </div>
      </div>
    </>
  );
};

export default RadText;

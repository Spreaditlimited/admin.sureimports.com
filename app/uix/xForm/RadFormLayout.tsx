import React from "react";
interface Props {
  children?: React.ReactNode;
  title?: string;
  subtitle?: string;
}
const RadFormLayout: React.FC<Props> = ({ children, title, subtitle }) => (
  <section className="mb-6 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-6">
    {(title || subtitle) && (
      <header className="mb-6 border-b border-border pb-4">
        {title && <h2 className="text-xl font-semibold">{title}</h2>}
        {subtitle && (
          <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
        )}
      </header>
    )}
    <div>{children}</div>
  </section>
);
export default RadFormLayout;

"use client";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-alert-dialog";
import { X } from "lucide-react";
import { adminButtons } from "@/lib/ui/admin-buttons";
export const Dialog = DialogPrimitive.Root;
export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = ({
  children,
}: {
  children: React.ReactNode;
}) => (
  <DialogPrimitive.Description className="mt-2 text-sm leading-6 text-muted-foreground">
    {children}
  </DialogPrimitive.Description>
);
export const DialogHeader = ({ children }: { children: React.ReactNode }) => (
  <div className="mb-5 pr-7 [&>h2]:text-xl [&>h2]:font-semibold [&>h2]:tracking-tight">
    {children}
  </div>
);
export function DialogContent({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
      <DialogPrimitive.Content
        className={
          "admin-theme-surface fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-card p-6 text-foreground shadow-xl " +
          className
        }
      >
        {children}
        <DialogPrimitive.Cancel
          aria-label="Close dialog"
          className={"absolute right-3 top-3 " + adminButtons.icon}
        >
          <X size={18} />
        </DialogPrimitive.Cancel>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
export function Button({
  variant = "default",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "outline" | "ghost" | "secondary";
}) {
  return (
    <button
      {...props}
      className={
        (variant === "default"
          ? adminButtons.primary
          : variant === "outline"
            ? adminButtons.outline
            : adminButtons.ghost) +
        " " +
        className
      }
    />
  );
}

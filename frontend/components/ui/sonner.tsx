"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner } from "sonner"

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          // Sonner ships its own low-contrast colour for [data-description];
          // mark these important so the toast body stays readable.
          description:
            "group-[.toast]:!text-foreground group-[.toast]:!opacity-100",
          // A text link ("Undo"), not a filled button. Important, because
          // sonner's own [data-button] styles would otherwise win.
          actionButton:
            "!bg-transparent !px-1 !text-foreground !font-medium underline underline-offset-4 hover:opacity-70",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }

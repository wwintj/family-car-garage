export type ControlledDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function FieldLabel({
  children,
  htmlFor,
}: {
  children: React.ReactNode;
  htmlFor: string;
}) {
  return (
    <label className="text-foreground text-sm font-medium" htmlFor={htmlFor}>
      {children}
    </label>
  );
}

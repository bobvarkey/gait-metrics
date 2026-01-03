interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  number?: number;
}

export function SectionHeader({ title, subtitle, number }: SectionHeaderProps) {
  return (
    <div className="flex items-baseline gap-3 mb-4 pb-2 border-b-2 border-primary">
      {number && (
        <span className="flex items-center justify-center w-7 h-7 rounded-full bg-primary text-primary-foreground text-sm font-bold">
          {number}
        </span>
      )}
      <div>
        <h3 className="text-lg font-bold text-foreground">{title}</h3>
        {subtitle && (
          <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

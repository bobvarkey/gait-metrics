import { Check } from 'lucide-react';

interface CheckboxItemProps {
  label: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
}

export function CheckboxItem({ label, checked, onChange, disabled = false }: CheckboxItemProps) {
  return (
    <label className={`flex items-center gap-2 cursor-pointer ${disabled ? 'opacity-50' : ''}`}>
      <div 
        className={`w-4 h-4 border-2 rounded flex items-center justify-center transition-colors ${
          checked 
            ? 'bg-primary border-primary' 
            : 'border-muted-foreground/40 bg-background'
        }`}
        onClick={() => !disabled && onChange?.(!checked)}
      >
        {checked && <Check className="h-3 w-3 text-primary-foreground" />}
      </div>
      <span className="text-sm text-foreground">{label}</span>
    </label>
  );
}

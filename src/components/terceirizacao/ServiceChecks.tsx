import { Checkbox } from "@/components/ui/checkbox";
import { OUTSOURCING_SERVICES } from "@/lib/outsourcing";

export function ServiceChecks({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2 pt-1">
      {OUTSOURCING_SERVICES.map((s) => (
        <label key={s.value} className="flex items-center gap-2 text-sm">
          <Checkbox
            disabled={disabled}
            checked={value.includes(s.value)}
            onCheckedChange={(c) => onChange(c ? [...value, s.value] : value.filter((v) => v !== s.value))}
          />
          {s.label}
        </label>
      ))}
    </div>
  );
}

import type { ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';

interface Base { id: string; label: string; hint?: ReactNode; error?: string }
function Notes({ id, hint, error }: Pick<Base, 'id' | 'hint' | 'error'>) {
  return <>{hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}{error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}</>;
}
const described = ({ id, hint, error }: Pick<Base, 'id' | 'hint' | 'error'>) => [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

export function TextField({ id, label, hint, error, value, onChange, max, rows, type = 'text', placeholder, autoComplete }: Base & { value: string; onChange: (v: string) => void; max: number; rows?: number; type?: string; placeholder?: string; autoComplete?: string }) {
  const shared = { id, value, maxLength: max, placeholder, 'aria-invalid': !!error, 'aria-describedby': described({ id, hint, error }) };
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{rows ? <Textarea {...shared} rows={rows} onChange={(e) => onChange(e.target.value)} /> : <Input {...shared} type={type} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} />}<Notes id={id} hint={hint} error={error} /></div>;
}

export function ChoiceField({ id, label, hint, error, value, onChange, options }: Base & { value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[] }) {
  return <fieldset className="space-y-3"><legend id={`${id}-label`} className="text-sm font-medium">{label}</legend>
    <RadioGroup id={id} value={value} onValueChange={onChange} aria-labelledby={`${id}-label`} aria-describedby={described({ id, hint, error })} className="gap-2">
      {options.map(([key, text]) => <Label key={key} htmlFor={`${id}-${key}`} className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-card p-3 font-normal leading-snug has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"><RadioGroupItem id={`${id}-${key}`} value={key} />{text}</Label>)}
    </RadioGroup><Notes id={id} hint={hint} error={error} /></fieldset>;
}

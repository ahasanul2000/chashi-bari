import { useId, type ReactNode } from 'react';
import { Controller, get as getPath, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { toast } from 'sonner';
import { Phone } from 'lucide-react';
import { apiError } from '@/lib/api';
import { DatePicker } from './ui/date-picker';
import { cn, enDigits, today } from '@/lib/utils';
import { Input, Label, Switch, Textarea, Checkbox } from './ui/core';
import { Select, type Option } from './ui/overlay';
import { Combobox } from './ui/combobox';
import { t } from '@/i18n';
import { C } from '@/i18n/common';


/** লেবেল + input + ভুল বার্তা */
export function Field({ label, error, hint, required, children, className, htmlFor, action }: {
  label?: ReactNode; error?: string; hint?: ReactNode; required?: boolean; children: ReactNode; className?: string; htmlFor?: string; action?: ReactNode;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {(label || action) && (
        <div className="flex items-center justify-between gap-2">
          {label && <Label htmlFor={htmlFor}>{label}{required && <span className="ml-0.5 text-destructive">*</span>}</Label>}
          {action}
        </div>
      )}
      {children}
      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const errOf = (form: UseFormReturn<any, any, any>, name: string) => (getPath(form.formState.errors, name) as { message?: string } | undefined)?.message;

interface Base<T extends FieldValues> { form: UseFormReturn<T, any, any>; name: Path<T>; label?: ReactNode; hint?: ReactNode; required?: boolean; className?: string; disabled?: boolean; placeholder?: string }

export function TextField<T extends FieldValues>({ form, name, label, hint, required, className, disabled, placeholder, type = 'text', autoFocus, autoComplete, inputClassName }: Base<T> & { type?: string; autoFocus?: boolean; autoComplete?: string; inputClassName?: string }) {
  const id = useId(); const error = errOf(form, name);
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <Input id={id} type={type} {...form.register(name)} aria-invalid={!!error || undefined} disabled={disabled} placeholder={placeholder}
        autoFocus={autoFocus} autoComplete={autoComplete} className={inputClassName} />
    </Field>
  );
}

export function TextareaField<T extends FieldValues>({ form, name, label, hint, required, className, disabled, placeholder, rows = 3 }: Base<T> & { rows?: number }) {
  const id = useId(); const error = errOf(form, name);
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <Textarea id={id} rows={rows} {...form.register(name)} aria-invalid={!!error || undefined} disabled={disabled} placeholder={placeholder} />
    </Field>
  );
}

/** টাকা/পরিমাণ — বাংলা সংখ্যাও নেয়, ডানে সাজানো */
export function NumberInput({ value, onChange, prefix, suffix, className, invalid, ...p }: {
  value: string | number | null | undefined; onChange: (v: string) => void; prefix?: ReactNode; suffix?: ReactNode; className?: string; invalid?: boolean;
  id?: string; placeholder?: string; disabled?: boolean; autoFocus?: boolean; onBlur?: () => void; allowNegative?: boolean; name?: string;
}) {
  const { allowNegative, ...rest } = p;
  return (
    <div className={cn('relative flex items-center', className)}>
      {prefix && <span className="pointer-events-none absolute left-3 text-sm text-muted-foreground">{prefix}</span>}
      <Input {...rest} inputMode="decimal" value={value ?? ''} aria-invalid={invalid || undefined}
        onChange={(e) => {
          const v = enDigits(e.target.value).replace(/,/g, '');
          if (v === '' || (allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/).test(v)) onChange(v);
        }}
        onFocus={(e) => e.target.select()}
        className={cn('num text-right', prefix && 'pl-7', suffix && 'pr-12')} />
      {suffix && <span className="pointer-events-none absolute right-3 text-xs text-muted-foreground">{suffix}</span>}
    </div>
  );
}

export function NumberField<T extends FieldValues>({ form, name, label, hint, required, className, disabled, placeholder, prefix, suffix, allowNegative }: Base<T> & { prefix?: ReactNode; suffix?: ReactNode; allowNegative?: boolean }) {
  const id = useId(); const error = errOf(form, name);
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <Controller control={form.control} name={name} render={({ field }) => (
        <NumberInput id={id} value={field.value} onChange={field.onChange} onBlur={field.onBlur} prefix={prefix} suffix={suffix}
          invalid={!!error} disabled={disabled} placeholder={placeholder} allowNegative={allowNegative} />
      )} />
    </Field>
  );
}

export const MoneyField = <T extends FieldValues,>(p: Base<T>) => <NumberField {...p} prefix="৳" placeholder={p.placeholder ?? '0'} />;

export function PhoneField<T extends FieldValues>({ form, name, label, hint, required, className, disabled }: Base<T>) {
  const id = useId(); const error = errOf(form, name);
  return (
    <Field label={label ?? t(C.mobile)} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <div className="relative">
        <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id={id} type="tel" inputMode="tel" placeholder="01XXXXXXXXX" className="num pl-9" disabled={disabled} aria-invalid={!!error || undefined}
          {...form.register(name, { setValueAs: (v) => (typeof v === 'string' ? enDigits(v).replace(/[\s-]/g, '') : v) })} />
      </div>
    </Field>
  );
}

export function DateField<T extends FieldValues>({ form, name, label, hint, required, className, disabled, allowFuture }: Base<T> & { allowFuture?: boolean }) {
  const id = useId(); const error = errOf(form, name);
  return (
    <Field label={label ?? t(C.date)} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <Controller control={form.control} name={name} render={({ field }) => (
        <DatePicker id={id} value={field.value} onChange={field.onChange} onBlur={field.onBlur} max={allowFuture ? undefined : today()}
          disabled={disabled} invalid={!!error} clearable={!required} />
      )} />
    </Field>
  );
}

export function SelectField<T extends FieldValues>({ form, name, label, hint, required, className, disabled, placeholder, options, clearable }: Base<T> & { options: Option[]; clearable?: boolean }) {
  const id = useId(); const error = errOf(form, name);
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <Controller control={form.control} name={name} render={({ field }) => (
        <Select id={id} value={field.value == null ? '' : String(field.value)} onChange={field.onChange} options={options}
          placeholder={placeholder} disabled={disabled} invalid={!!error} clearable={clearable} />
      )} />
    </Field>
  );
}

export function ComboField<T extends FieldValues>({ form, name, label, hint, required, className, disabled, placeholder, options, clearable, footer }: Base<T> & { options: Option[]; clearable?: boolean; footer?: ReactNode }) {
  const id = useId(); const error = errOf(form, name);
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <Controller control={form.control} name={name} render={({ field }) => (
        <Combobox id={id} value={field.value == null ? '' : String(field.value)} onChange={field.onChange} options={options}
          placeholder={placeholder} disabled={disabled} invalid={!!error} clearable={clearable} footer={footer} />
      )} />
    </Field>
  );
}

export function SwitchField<T extends FieldValues>({ form, name, label, hint, className, disabled }: Omit<Base<T>, 'required'>) {
  const id = useId();
  return (
    <Controller control={form.control} name={name} render={({ field }) => (
      <label htmlFor={id} className={cn('flex cursor-pointer items-start justify-between gap-4 rounded-lg border bg-card px-3 py-2.5', disabled && 'opacity-60', className)}>
        <span className="min-w-0">
          <span className="block text-sm font-medium">{label}</span>
          {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
        </span>
        <Switch id={id} checked={!!field.value} onCheckedChange={field.onChange} disabled={disabled} className="mt-0.5" />
      </label>
    )} />
  );
}

export function CheckboxField<T extends FieldValues>({ form, name, label, className, disabled }: Omit<Base<T>, 'required' | 'hint'>) {
  const id = useId();
  return (
    <Controller control={form.control} name={name} render={({ field }) => (
      <label htmlFor={id} className={cn('flex cursor-pointer items-center gap-2 text-sm', className)}>
        <Checkbox id={id} checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} disabled={disabled} />
        {label}
      </label>
    )} />
  );
}

/**
 * Server-এর ভুল (zod issues) form-এর ঠিক field-এ বসায়; field না মিললে toast।
 * সব সময় true ফেরত দেয় যাতে `catch` থেকে সরাসরি ব্যবহার করা যায়।
 */
export function applyServerError<T extends FieldValues>(form: UseFormReturn<T, any, any>, e: unknown) {
  const err = apiError(e);
  const values = form.getValues() as Record<string, unknown>;
  const known = (path: string) => path && getPath(values, path) !== undefined;
  let placed = false;
  for (const i of err.issues ?? (err.field ? [{ field: err.field, message: err.message }] : [])) {
    if (known(i.field)) { form.setError(i.field as any, { type: 'server', message: i.message }, { shouldFocus: !placed }); placed = true; }
  }
  if (!placed) toast.error(err.message);
  return true;
}

/** Form-এর নিচে বোতামের সারি */
export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center justify-end gap-2', className)}>{children}</div>;
}

/** form-এর অংশ ভাগ করতে */
export function FormSection({ title, description, children, className, stacked }: { title: ReactNode; description?: ReactNode; children: ReactNode; className?: string; /** চওড়া টেবিলের জন্য: শিরোনাম উপরে */ stacked?: boolean }) {
  return (
    <section className={cn('grid gap-x-8 gap-y-4 border-b py-6 first:pt-0 last:border-0', !stacked && 'md:grid-cols-[14rem_1fr]', className)}>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

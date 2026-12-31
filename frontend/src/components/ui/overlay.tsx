import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Dialog as D, DropdownMenu as DM, Popover as P, Select as S, Tabs as T } from 'radix-ui';
import { AlertTriangle, Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button, Label, Textarea, inputBase } from './core';
import { t } from '@/i18n';
import { C } from '@/i18n/common';

/* ───────── Dialog ───────── */
const overlayCls = 'fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] data-[state=open]:animate-[fade_150ms] data-[state=closed]:animate-out';

export function Dialog({ open, onOpenChange, title, description, children, footer, size = 'md', dismissible = true }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode;
  children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'; dismissible?: boolean;
}) {
  const w = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', '2xl': 'max-w-6xl' }[size];
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={overlayCls} />
        <D.Content
          onInteractOutside={(e) => { if (!dismissible) e.preventDefault(); }}
          className={cn('fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-card shadow-2xl animate-in focus:outline-none data-[state=closed]:animate-out', w)}
        >
          <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
            <div className="min-w-0">
              <D.Title className="text-base font-semibold leading-tight">{title}</D.Title>
              {description ? <D.Description className="mt-1 text-[13px] text-muted-foreground">{description}</D.Description> : <D.Description className="sr-only">{String(title)}</D.Description>}
            </div>
            <D.Close asChild><Button variant="ghost" size="icon-sm" className="-mr-2 -mt-1" aria-label={t(C.close)}><X /></Button></D.Close>
          </div>
          <div className="relative min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/40 px-5 py-3 rounded-b-xl">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** ডান দিক থেকে খোলা প্যানেল — বিস্তারিত দেখার জন্য */
export function Sheet({ open, onOpenChange, title, description, children, footer, width = 'max-w-xl' }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={overlayCls} />
        <D.Content className={cn('fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-card shadow-2xl focus:outline-none data-[state=open]:animate-[slidein_200ms_ease-out]', width)}>
          <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
            <div className="min-w-0">
              <D.Title className="text-base font-semibold leading-tight">{title}</D.Title>
              {description ? <D.Description asChild><div className="mt-1 text-[13px] text-muted-foreground">{description}</div></D.Description> : <D.Description className="sr-only">{String(title)}</D.Description>}
            </div>
            <D.Close asChild><Button variant="ghost" size="icon-sm" className="-mr-2" aria-label={t(C.close)}><X /></Button></D.Close>
          </div>
          <div className="relative min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/40 px-5 py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/* ───────── Confirm (promise দিয়ে) ───────── */
interface ConfirmOpts {
  title: string; description?: ReactNode; confirmText?: string; tone?: 'danger' | 'default';
  /** দিলে কারণ লিখতে হবে; ফলাফলে reason আসে */
  reason?: { label: string; placeholder?: string };
}
type ConfirmFn = (o: ConfirmOpts) => Promise<false | { reason: string }>;
const ConfirmCtx = createContext<ConfirmFn>(() => Promise.resolve(false));
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const resolver = useRef<(v: false | { reason: string }) => void>(() => {});

  const confirm = useCallback<ConfirmFn>((o) => {
    setOpts(o); setReason(''); setTouched(false);
    return new Promise((res) => { resolver.current = res; });
  }, []);
  const close = (v: false | { reason: string }) => { resolver.current(v); setOpts(null); };
  const ok = () => {
    if (opts?.reason && !reason.trim()) { setTouched(true); return; }
    close({ reason: reason.trim() });
  };
  const danger = opts?.tone === 'danger';

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <D.Root open={!!opts} onOpenChange={(o) => { if (!o) close(false); }}>
        <D.Portal>
          <D.Overlay className={overlayCls} />
          <D.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 shadow-2xl animate-in focus:outline-none">
            <div className="flex gap-4">
              <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', danger ? 'bg-red-100 text-red-600 dark:bg-red-950' : 'bg-secondary text-primary')}>
                {danger ? <AlertTriangle className="size-5" /> : <Check className="size-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <D.Title className="font-semibold">{opts?.title}</D.Title>
                <D.Description asChild><div className="mt-1.5 text-sm text-muted-foreground">{opts?.description}</div></D.Description>
                {opts?.reason && (
                  <div className="mt-4 space-y-1.5">
                    <Label htmlFor="confirm-reason">{opts.reason.label} <span className="text-destructive">*</span></Label>
                    <Textarea id="confirm-reason" autoFocus value={reason} placeholder={opts.reason.placeholder} aria-invalid={touched && !reason.trim()}
                      onChange={(e) => setReason(e.target.value)} className="min-h-16" />
                    {touched && !reason.trim() && <p className="text-xs text-destructive">{t(C.writeX(opts.reason.label))}</p>}
                  </div>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => close(false)}>{t(C.keep)}</Button>
              <Button variant={danger ? 'destructive' : 'default'} onClick={ok}>{opts?.confirmText ?? t(C.confirm)}</Button>
            </div>
          </D.Content>
        </D.Portal>
      </D.Root>
    </ConfirmCtx.Provider>
  );
}

/* ───────── Dropdown menu ───────── */
export const Menu = DM.Root;
export const MenuTrigger = DM.Trigger;
export function MenuContent({ className, align = 'end', ...p }: React.ComponentProps<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content align={align} sideOffset={6} className={cn('z-50 min-w-44 overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg animate-in', className)} {...p} />
    </DM.Portal>
  );
}
export function MenuItem({ className, danger, ...p }: React.ComponentProps<typeof DM.Item> & { danger?: boolean }) {
  return (
    <DM.Item
      className={cn('relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground',
        danger && 'text-destructive data-[highlighted]:bg-red-50 dark:data-[highlighted]:bg-red-950 [&_svg]:text-destructive', className)}
      {...p}
    />
  );
}
export function MenuCheckItem({ className, children, ...p }: React.ComponentProps<typeof DM.CheckboxItem>) {
  return (
    <DM.CheckboxItem className={cn('relative flex cursor-default select-none items-center rounded-md py-1.5 pl-7 pr-2 text-sm outline-none data-[highlighted]:bg-accent', className)} {...p}>
      <DM.ItemIndicator className="absolute left-2 flex items-center"><Check className="size-4" /></DM.ItemIndicator>
      {children}
    </DM.CheckboxItem>
  );
}
export const MenuLabel = ({ children }: { children: ReactNode }) => <DM.Label className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{children}</DM.Label>;
export const MenuSeparator = () => <DM.Separator className="-mx-1 my-1 h-px bg-border" />;

/* ───────── Popover ───────── */
export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverAnchor = P.Anchor;
export function PopoverContent({ className, align = 'start', ...p }: React.ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content align={align} sideOffset={6} className={cn('z-50 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg outline-none animate-in', className)} {...p} />
    </P.Portal>
  );
}

/* ───────── Select ───────── */
export interface Option { value: string; label: ReactNode; hint?: ReactNode; disabled?: boolean }
export function Select({ value, onChange, options, placeholder: ph, className, disabled, invalid, id, clearable, size = 'default' }: {
  value: string | undefined | null; onChange: (v: string) => void; options: Option[]; placeholder?: string; className?: string;
  disabled?: boolean; invalid?: boolean; id?: string; clearable?: boolean; size?: 'default' | 'sm';
}) {
  const NONE = '__none__';
  const placeholder = ph ?? t(C.select);
  return (
    <S.Root value={value ? String(value) : clearable ? NONE : undefined} onValueChange={(v) => onChange(v === NONE ? '' : v)} disabled={disabled}>
      <S.Trigger id={id} aria-invalid={invalid || undefined}
        className={cn(inputBase, size === 'sm' ? 'h-8 text-[13px]' : 'h-9', 'items-center justify-between gap-2 text-left data-[placeholder]:text-muted-foreground/70 [&>span]:truncate', className)}>
        <S.Value placeholder={placeholder} />
        <S.Icon><ChevronDown className="size-4 opacity-50" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4} className="z-50 max-h-[min(var(--radix-select-content-available-height),22rem)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border bg-popover shadow-lg animate-in">
          <S.Viewport className="p-1">
            {clearable && <SelectItem value={NONE}><span className="text-muted-foreground">{placeholder}</span></SelectItem>}
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}{o.hint && <span className="ml-2 text-xs text-muted-foreground">{o.hint}</span>}
              </SelectItem>
            ))}
            {!options.length && <div className="px-2 py-3 text-center text-sm text-muted-foreground">{t(C.empty)}</div>}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
function SelectItem({ children, ...p }: React.ComponentProps<typeof S.Item>) {
  return (
    <S.Item className="relative flex cursor-default select-none items-center rounded-md py-1.5 pl-7 pr-2 text-sm outline-none data-[highlighted]:bg-accent data-[disabled]:opacity-50" {...p}>
      <S.ItemIndicator className="absolute left-2 flex items-center"><Check className="size-4 text-primary" /></S.ItemIndicator>
      <S.ItemText>{children}</S.ItemText>
    </S.Item>
  );
}

/* ───────── Tabs ───────── */
export const Tabs = T.Root;
export const TabsContent = T.Content;
export function TabsList({ className, ...p }: React.ComponentProps<typeof T.List>) {
  return <T.List className={cn('inline-flex h-9 items-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground', className)} {...p} />;
}
export function TabsTrigger({ className, ...p }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn('inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm [&_svg]:size-4', className)}
      {...p}
    />
  );
}

/** উপরের Tabs-এর মত কিন্তু underline ধরনের — পাতার ভেতরের section-এর জন্য */
export function LineTabs({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: { value: string; label: ReactNode; count?: number }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b">
      {items.map((t) => (
        <button key={t.value} type="button" onClick={() => onChange(t.value)}
          className={cn('-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
            value === t.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
          {t.label}
          {t.count != null && <span className={cn('rounded-full px-1.5 text-xs', value === t.value ? 'bg-primary/10 text-primary' : 'bg-muted')}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

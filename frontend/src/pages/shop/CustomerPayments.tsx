import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HandCoins } from 'lucide-react';
import { useAccounts } from '@/lib/queries';
import type { CustomerPaymentRow } from '@/lib/types';
import { Can, PageHeader } from '@/components/layout';
import { Button } from '@/components/ui/core';
import { FilterSelect, TableToolbar, useListState, useServerList } from '@/components/data-table';
import { DateRange } from '../stock/Stock';
import { CustomerPaymentDialog, CustomerPaymentsTable } from './shared';
import { t } from '@/i18n';
import { SA } from '@/i18n/sales';
import { SH } from '@/i18n/shop';

export default function CustomerPayments() {
  const [sp, setSp] = useSearchParams();
  const [creating, setCreating] = useState(sp.get('new') === '1');
  const state = useListState({ defaultSort: 'date:desc', filterKeys: ['accountId', 'kind', 'from', 'to'] });
  const { data, isLoading, isFetching, error } = useServerList<CustomerPaymentRow>('/customer-payments', state);
  const acc = useAccounts({ includeInactive: true });
  useEffect(() => { if (sp.get('new')) setSp((p) => { const n = new URLSearchParams(p); n.delete('new'); return n; }, { replace: true }); }, [sp, setSp]);

  return (
    <>
      <PageHeader title={t(SH.paymentsTitle)} description={t(SH.paymentsSubtitle)}
        actions={<Can perm="customers.pay"><Button onClick={() => setCreating(true)}><HandCoins />{t(SH.receiveTitle)}</Button></Can>} />
      <CustomerPaymentsTable state={state} data={data} loading={isLoading} fetching={isFetching} error={error}
        toolbar={<TableToolbar state={state} searchPlaceholder={t(SH.paySearchPh)} filters={<>
          <FilterSelect state={state} name="accountId" placeholder={t(SH.allAccounts)} options={acc.options} />
          <FilterSelect state={state} name="kind" placeholder={t(SH.allKinds)} options={[{ value: 'receive', label: t(SA.receive) }, { value: 'refund', label: t(SA.refund) }]} />
          <DateRange from={state.filters.from} to={state.filters.to} onChange={(from, to) => state.setFilters({ from, to })} />
        </>} />} />
      <CustomerPaymentDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

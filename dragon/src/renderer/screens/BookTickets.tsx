import { useEffect, useState } from 'react';
import { call } from '../api';
import { Empty, Panel, StatusChip, useAction, useUi } from '../components/ui';
import { TicketConfig } from '../../shared/types';
import { trainNumber } from '../../shared/validation';
import { useNow, WindowBadge } from '../components/alerts';

const QT: Record<string, string> = { GENERAL: 'GN', TATKAL: 'TQ', 'PREMIUM TATKAL': 'PT', LADIES: 'LD', 'SENIOR CITIZEN': 'SS' };
const fmt = (d: string) => (d ? d.split('-').reverse().join('-') : '');

export default function BookTickets(props: { onClose: () => void; refreshKey: number; onEdit: (id: number) => void; onLaunch: (id: number) => void }) {
  const [list, setList] = useState<TicketConfig[]>([]);
  const act = useAction();
  const { confirm } = useUi();
  const now = useNow();
  const load = () => call<TicketConfig[]>('tickets.list').then(setList);
  useEffect(() => { void load(); }, [props.refreshKey]);

  return (
    <Panel testId="book-tickets" onClose={props.onClose} width="w-[1080px]"
      title={<span>Total Ticket <span className="ml-2 text-[13px] text-cyanx align-middle" data-testid="ticket-count">{String(list.length).padStart(2, '0')}</span></span>}>
      {list.length === 0 ? <Empty title="No saved tickets" sub="Create one with + New Ticket and press SAVE." /> : (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead><tr>
              {['Train No', 'Name', 'From', 'To', 'Date', 'Passengers', 'QT', 'CLS', 'Env', 'Opens in', 'Status', 'Open', 'Edit', 'Copy', 'Delete'].map((h) => <th key={h} className="th">{h}</th>)}
            </tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="hover:bg-white/[.03]" data-testid="ticket-row">
                  <td className="td font-bold text-ocean-400">{trainNumber(t.train) || '—'}</td>
                  <td className="td font-semibold uppercase">{t.ticketName}</td>
                  <td className="td font-bold">{t.from}</td>
                  <td className="td font-bold">{t.to}</td>
                  <td className="td font-semibold">{fmt(t.date)}</td>
                  <td className="td max-w-[180px] truncate" title={t.passengers.map((p) => p.name).join(', ')}>{t.passengers.length} · {t.passengers.map((p) => p.name.split(' ')[0]).join(', ')}</td>
                  <td className="td font-bold">{QT[t.quota] ?? t.quota}</td>
                  <td className="td font-bold">{t.cls}</td>
                  <td className="td text-[10.5px]">{t.providerEnv === 'SANDBOX' ? 'SBX' : 'API'}</td>
                  <td className="td"><WindowBadge date={t.date} quota={t.quota} cls={t.cls} now={now} testId="row-countdown" /></td>
                  <td className="td"><StatusChip s={t.status} /></td>
                  <td className="td"><button data-testid="ticket-open" className="btn-primary btn-sm" onClick={() => props.onLaunch(t.id!)}>Open</button></td>
                  <td className="td"><button className="btn-ghost btn-sm" onClick={() => props.onEdit(t.id!)}>Edit</button></td>
                  <td className="td"><button data-testid="ticket-dup" className="btn-ghost btn-sm" onClick={() => act(() => call('tickets.duplicate', t.id), 'Duplicated').then(load)}>Copy</button></td>
                  <td className="td"><button data-testid="ticket-del" className="btn-danger btn-sm" onClick={async () => { if (await confirm(`Delete ticket "${t.ticketName}"?`, { danger: true, ok: 'Delete' })) { await act(() => call('tickets.delete', t.id), 'Deleted'); void load(); } }}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-end gap-2 p-3">
            <button className="btn-danger" onClick={async () => { if (await confirm('Delete ALL saved tickets?', { danger: true, ok: 'Delete all' })) { await act(() => call('tickets.deleteAll'), 'All tickets deleted'); void load(); } }}>Delete All</button>
            <button className="btn-primary" onClick={async () => { if (await confirm(`Open all ${list.length} tickets? Each run still pauses for your verification and payment approval.`)) list.forEach((t) => props.onLaunch(t.id!)); }}>Open All Ticket</button>
          </div>
        </div>
      )}
    </Panel>
  );
}

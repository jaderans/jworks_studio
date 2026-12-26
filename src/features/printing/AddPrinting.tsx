import { useState } from 'react';
import { Printer, Trash2 } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { Button, IconButton } from '../../components/ui';
import { settingValue } from '../../db/settings';
import { useSettingRows } from '../../hooks/data';
import { lineTotal, shopFrom, withBands, withVolume } from '../../domain/print';
import { PrintLineBuilder } from './LineBuilder';
import { peso } from '../../lib/money';
import type { PrintLine, ProposalItem } from '../../db/types';

/** A print line as a quote line: priced from the rate cards, never counted as the design package (no rush or revision % on it). */
export const itemFromPrintLine = (l: PrintLine): ProposalItem => ({ packageId: null, label: l.label, qty: l.qty, unitPrice: l.unitPrice, unit: 'piece', months: 1, base: false, printing: true });

/**
 * "Add printing" on a quote: stickers, button pins, art prints or general printing from the price lists.
 * The lines go on the quote together when the dialog closes, priced as one order: pins of one size across
 * designs reach their band together, and the sheets their volume discount.
 */
export function AddPrintingButton({ onAdd }: { onAdd: (item: ProposalItem) => void }) {
  const rows = useSettingRows();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState<PrintLine[]>([]);
  const rates = settingValue(rows, 'printRates');
  const shop = shopFrom(settingValue(rows, 'printShop'));
  const priced = withVolume(rates, withBands(shop, added));
  const close = () => {
    for (const l of priced) onAdd(itemFromPrintLine(l));
    setOpen(false);
    setAdded([]);
  };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Printer size={16} /> Add printing
      </Button>
      {open ? (
        <Dialog
          open
          onClose={close}
          title="Add printing to the quote"
          size="wide"
          footer={
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          }
        >
          <p className="muted small">Priced from Production → Products &amp; rates. The lines go on the quote when you press Done; change a price there if this customer gets a different one.</p>
          <PrintLineBuilder
            rates={rates}
            shop={shop}
            kinds={['print', 'sheets', 'peel', 'pack', 'illustration']}
            start="print"
            existing={added}
            idPrefix="qp"
            addLabel="Add to the quote"
            onAdd={(l) => setAdded((a) => [...a, l])}
          />
          {priced.length ? (
            <div className="stack tight" aria-live="polite">
              <span className="label strong small">Goes on the quote</span>
              <ul className="print-lines plain">
                {priced.map((l, i) => (
                  <li key={i} className="row between">
                    <span className={l.kind === 'discount' ? 'strong' : undefined}>
                      {l.kind === 'discount' ? l.label : `${l.qty} × ${l.label}`} · {peso(lineTotal(l))}
                    </span>
                    {l.kind !== 'discount' ? (
                      <IconButton label={`Remove ${l.label}`} size="sm" plain onClick={() => setAdded((a) => a.filter((_, k) => k !== i))}>
                        <Trash2 size={15} />
                      </IconButton>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}

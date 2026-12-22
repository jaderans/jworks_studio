import { useState } from 'react';
import { Printer } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { Button } from '../../components/ui';
import { settingValue } from '../../db/settings';
import { useSettingRows } from '../../hooks/data';
import { lineTotal, shopFrom, volumeLine } from '../../domain/print';
import { PrintLineBuilder } from './LineBuilder';
import { peso } from '../../lib/money';
import type { PrintLine, ProposalItem } from '../../db/types';

/** A print line as a quote line: priced from the rate cards, never counted as the design package (no rush or revision % on it). */
export const itemFromPrintLine = (l: PrintLine): ProposalItem => ({ packageId: null, label: l.label, qty: l.qty, unitPrice: l.unitPrice, unit: 'piece', months: 1, base: false, printing: true });

/** "Add printing" on a quote: stickers or general printing from the price lists, as quote lines. */
export function AddPrintingButton({ onAdd }: { onAdd: (item: ProposalItem) => void }) {
  const rows = useSettingRows();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState<PrintLine[]>([]);
  const rates = settingValue(rows, 'printRates');
  const shop = shopFrom(settingValue(rows, 'printShop'));
  // The sheet volume discount for what was added this time: one line, added when the dialog closes.
  const discount = volumeLine(rates, added);
  const close = () => {
    if (discount) onAdd(itemFromPrintLine(discount));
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
          <p className="muted small">Priced from the printing price lists (Printing → Printing prices and Sticker rates). Each line goes on the quote; change its price there if this customer gets a different one.</p>
          <PrintLineBuilder
            rates={rates}
            shop={shop}
            kinds={['print', 'sheets', 'peel', 'pack', 'illustration']}
            start="print"
            idPrefix="qp"
            addLabel="Add to the quote"
            onAdd={(l) => {
              onAdd(itemFromPrintLine(l));
              setAdded((a) => [...a, l]);
            }}
          />
          {added.length ? (
            <div className="stack tight" aria-live="polite">
              <span className="label strong small">Added to the quote</span>
              <ul className="print-lines">
                {added.map((l, i) => (
                  <li key={i}>
                    {l.qty} × {l.label} · {peso(lineTotal(l))}
                  </li>
                ))}
              </ul>
              {discount ? (
                <p className="small">
                  <b>{discount.label}</b>: {peso(lineTotal(discount))}, added to the quote when you press Done.
                </p>
              ) : null}
            </div>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}

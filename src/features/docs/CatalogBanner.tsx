import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DownloadCloud } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Button, Callout } from '../../components/ui';
import { catalogStatus, loadCatalog } from '../../services/catalog';
import { SEED_TEMPLATES } from '../../domain/contractTemplates';

const PACKAGES_V5 =
  'Merch packages (Starter, Essentials, Signature and Full Collection) and 13 new merch items such as hand fans, umbrellas, photocards, mousepads and phone cases; the new Print Media Design Agreement with 4 print packages and 20 new print items such as poster series, catalogs, table tents, digital menu screens, billboards, wall murals and vehicle wraps; and higher large-format design prices (menu boards, signage, roll-ups, tarpaulins).';
const ADS_V6 =
  'Social media ads: the Social Media Ads Design Agreement (4 ads packages, 2 monthly ad refresh plans, single static, carousel and video ads) and the Social Media Ads & Management Agreement (plans for 1 to 4 accounts, an extra-account add-on); the Stickers, Pins & Print Merch Agreement with 4 sticker & pin packages, button pins, bookmarks, photocards and postcards; ads management at ₱5,000 a month and a simple pin design at ₱130, like a sticker design.';
const STICKERS = 'Sticker design prices of ₱130 simple and ₱250 detailed a design, as on the POS.';
const ACADEMIC =
  'Academic commissions: thesis and research brochures, proposal-defense, class report and lecture slides, slide templates, reviewers, capstone logos and a Thesis Defense Kit (slides, poster and brochure), with student prices; the Thesis & Research contract becomes Academic & Thesis Visuals.';

/** Offers the current price list and contract templates once per catalog version (edited items stay as they are). */
export function CatalogBanner() {
  const app = useApp();
  const status = useLiveQuery(catalogStatus, []);
  const [busy, setBusy] = useState(false);
  if (!status?.needs || !app.can('money')) return null;
  const v = status.version;
  const title = v < 1 ? 'Load the current price list and contract templates' : v < 2 ? 'New: 9 contract templates and 14 price list sections' : v < 5 ? 'New: merch packages and the Print Media contract' : 'New: social media ads and the sticker & pin contract';
  const body =
    v < 1
      ? `Adds the price list (business and student prices, add-ons, ownership, merch production, printing, kits, academic work and video) and the ${SEED_TEMPLATES.length} contract templates. The old SMM-only packages are archived, so old quotes still open.`
      : v < 2
        ? `Merch Production, Packaging & Labels, Illustration & Mascot, Design Retainer, Weddings & Celebrations, Academic & Thesis Visuals, Company Profile & Pitch Deck, Government & LGU, and Print Media Design, each with its prices; plus situation kits, stationery, printing (sintra menu boards, sticker labels, tarps), video, and sticker design prices that match the POS. ${ACADEMIC} ${PACKAGES_V5} ${ADS_V6} Items you edited stay as they are.`
        : `${[v < 3 ? ACADEMIC : '', v < 4 ? STICKERS : '', v < 5 ? PACKAGES_V5 : '', ADS_V6].filter(Boolean).join(' ')} Items you edited stay as they are.`;
  return (
    <Callout tone="info" title={title}>
      <div className="row wrap between">
        <span>{body}</span>
        <Button
          variant="teal"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await loadCatalog();
              const extra = [r.repriced ? `${r.repriced} prices updated` : '', r.updated ? `${r.updated} template${r.updated === 1 ? '' : 's'} updated` : ''].filter(Boolean).join('; ');
              app.toast(`Added ${r.added} price list items${r.templates ? ` and ${r.templates} contract templates` : ''}${extra ? `. ${extra}` : ''}`, { tone: 'good', ms: 8000 });
            } finally {
              setBusy(false);
            }
          }}
        >
          <DownloadCloud size={16} /> {busy ? 'Adding…' : v < 1 ? 'Load it' : 'Add them'}
        </Button>
      </div>
    </Callout>
  );
}

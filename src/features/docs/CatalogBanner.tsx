import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DownloadCloud } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Button, Callout } from '../../components/ui';
import { catalogStatus, loadCatalog } from '../../services/catalog';
import { SEED_TEMPLATES } from '../../domain/contractTemplates';

const PACKAGES_V5 =
  'Merch packages (Starter, Essentials, Signature and Full Collection) and 13 new merch items such as hand fans, umbrellas, photocards, mousepads and phone cases; the new Print Media Design Agreement with 4 print packages and new print items such as poster series, catalogs, lookbooks and digital menu screens; and higher design prices for menu boards, signage, roll-ups and tarpaulins.';
const ADS_V6 =
  'Social media ads: the Social Media Ads Design Agreement (4 ads packages, 2 monthly ad refresh plans, single static, carousel and video ads) and the Social Media Ads & Management Agreement (plans for 1 to 4 accounts, an extra-account add-on); the Stickers, Pins & Print Merch Agreement with 4 sticker & pin packages, button pins, bookmarks, photocards and postcards; ads management at ₱5,000 a month and a simple pin design at ₱130, like a sticker design.';
const RETIRED_V7 =
  'What the studio doesn’t make or offer comes off the price list: tarpaulin, signage, acrylic, roll-up, X-banner and PVC ID printing; table tent, placemat, shelf talker, window decal, wayfinding, billboard, mural and vehicle wrap design; and enamel pins, acrylic keychains and standees, ID laces, shirts, totes, mugs, tumblers, notebooks and patches made to order. They are archived, so old quotes still open. The print packages hold menu boards, menu screens, price tags and certificates instead of tarpaulins, signage and roll-up banners, and the Print Media and Merch Production contracts change to match.';
const PINS_V8 =
  'Button pins made to order match the sticker & pin contract: from 10 pins at ₱35 (58 mm), ₱30 (44 mm) and ₱25 (32 mm), and ₱25, ₱20 and ₱15 each from 100, ready in 2–5 days; the 25 mm size is archived.';
const RATES_V9 =
  'The Sticker & Pins rate card 2026: button pins in five bands by the pins of one size (58 mm ₱35, ₱32, ₱29, ₱27 and ₱25 from 251), art prints by size and stock, waterproof vinyl labels at ₱80, and the sticker contract with 5–25% off the sheet price from 15 sheets and prices held 30 days. The old two-band pin rows and art print rows are archived.';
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
  const title = v < 1 ? 'Load the current price list and contract templates' : v < 2 ? 'New: 9 contract templates and 14 price list sections' : v < 5 ? 'New: merch packages and the Print Media contract' : v < 6 ? 'New: social media ads and the sticker & pin contract' : v < 7 ? 'Price list update: what the studio doesn’t make or offer comes off' : 'Price list update: the Sticker & Pins rate card 2026';
  const body =
    v < 1
      ? `Adds the price list (business and student prices, add-ons, ownership, merch production, printing, kits, academic work and video) and the ${SEED_TEMPLATES.length} contract templates. The old SMM-only packages are archived, so old quotes still open.`
      : v < 2
        ? `Merch Production, Packaging & Labels, Illustration & Mascot, Design Retainer, Weddings & Celebrations, Academic & Thesis Visuals, Company Profile & Pitch Deck, Government & LGU, and Print Media Design, each with its prices; plus situation kits, stationery, printing (sintra menu boards, sticker labels, business cards, flyers), video, and sticker design prices that match the POS. ${ACADEMIC} ${PACKAGES_V5} ${ADS_V6} ${RETIRED_V7} ${PINS_V8} ${RATES_V9} Items you edited stay as they are.`
        : `${[v < 3 ? ACADEMIC : '', v < 4 ? STICKERS : '', v < 5 ? PACKAGES_V5 : '', v < 6 ? ADS_V6 : '', v < 7 ? RETIRED_V7 : '', v < 8 ? PINS_V8 : '', RATES_V9].filter(Boolean).join(' ')} Items you edited stay as they are.`;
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
              const extra = [
                r.repriced ? `${r.repriced} prices updated` : '',
                r.revised ? `${r.revised} package${r.revised === 1 ? '' : 's'} updated` : '',
                r.updated ? `${r.updated} template${r.updated === 1 ? '' : 's'} updated` : '',
                r.archived ? `${r.archived} item${r.archived === 1 ? '' : 's'} archived` : '',
              ]
                .filter(Boolean)
                .join('; ');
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

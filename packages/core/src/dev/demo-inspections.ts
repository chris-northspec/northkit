import { createDb, type Db } from '@northkit/db';
import type pg from 'pg';
import { loadActor } from '../auth/sessions';
import type { ActorContext } from '../context';
import { addCertificate, recordInspection, recordPreUseCheck } from '../services/inspections';
import { addDays, today } from '../services/movements';
import { random, type DemoItem } from './demo-company';

// Three years of fictional inspection history for the demo company (S4): every scheduled
// inspection recorded at least once, so due dates spread over the coming year with a few
// overdue, some due this month and some due soon; eight items quarantined by a failed
// result (one of them from a failed pre-use check at check-out); thorough-examination
// reports kept against the lifting gear, two of them expired; and pre-use checks in the
// record. It goes through the same services the screens use, so the database's rules apply
// to the demo too. The plan comes from a fixed seed, so a second run makes the same history.

export interface DemoInspectionsResult {
  records: number;
  quarantined: number;
  certificates: number;
  overdue: number;
}

interface Ctx {
  pool: pg.Pool;
  items: readonly DemoItem[];
  itemIds: ReadonlyMap<string, string>;
  now?: Date;
}

const EXTERNAL = [
  { name: 'K Ahmed', company: 'Northern Lifting Services (fictional)' },
  { name: 'D Okafor', company: 'Pennine Test and Calibration (fictional)' },
  { name: 'S Byrne', company: 'Moorside PAT Testing (fictional)' },
];

// A one-page PDF saying what it is: enough for a viewer to open, nothing copied from anyone.
function reportPdf(title: string, asset: string, issued: string): Uint8Array {
  const text = `${title} - ${asset} - issued ${issued} - fictional demo document`;
  const stream = `BT /F1 12 Tf 40 760 Td (${text.replace(/[()\\]/g, '')}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

export async function seedDemoInspections(ctx: Ctx): Promise<DemoInspectionsResult> {
  const db: Db = createDb(ctx.pool);
  const rnd = random(20261209);
  const now = ctx.now ?? new Date();
  const todayHere = today(now, 'Europe/London');
  const result: DemoInspectionsResult = { records: 0, quarantined: 0, certificates: 0, overdue: 0 };

  const actors = new Map<string, ActorContext>();
  const actorFor = async (email: string): Promise<ActorContext> => {
    let a = actors.get(email);
    if (!a) {
      const { rows } = await ctx.pool.query<{ id: string }>(
        'SELECT id FROM core.users WHERE email = $1',
        [email],
      );
      a = await db.transaction().execute((tx) => loadActor(tx, rows[0]!.id, { allSites: true }));
      actors.set(email, a);
    }
    return a;
  };
  const manager = await actorFor('demo.kitmanager@northkit.test');
  const operatives = [
    'demo.operative1@northkit.test',
    'demo.operative2@northkit.test',
    'demo.operative3@northkit.test',
    'demo.operative4@northkit.test',
  ];

  // Every live item's schedules, as the kind rules made them.
  const schedules = (
    await ctx.pool.query<{
      id: string;
      item_id: string;
      rule_type: string;
      title: string;
      interval_value: number;
      interval_unit: string;
    }>(
      `SELECT s.id, s.item_id, s.rule_type, s.title, s.interval_value, s.interval_unit
         FROM inspections.schedules s JOIN register.items i ON i.id = s.item_id
        WHERE s.active AND i.status <> 'retired' ORDER BY i.asset_number, s.rule_type`,
    )
  ).rows;
  const intervalDays = (v: number, unit: string) => (unit === 'months' ? v * 30 : v);
  const byItem = new Map(ctx.items.map((i) => [ctx.itemIds.get(i.tag)!, i]));

  // 1. The last recorded result for each schedule, placed so that the due dates spread:
  // most in date, about one in eight due this month or soon, one in twenty-five overdue.
  let n = 0;
  for (const s of schedules) {
    const item = byItem.get(s.item_id);
    if (!item || item.retiredReason) continue;
    n += 1;
    const days = intervalDays(s.interval_value, s.interval_unit);
    const roll = rnd();
    // Where the due date lands relative to today.
    const dueIn =
      roll < 0.04
        ? -1 - Math.floor(rnd() * 40)
        : roll < 0.16
          ? Math.floor(rnd() * 30)
          : 31 + Math.floor(rnd() * Math.max(days - 31, 60));
    const inspectedOn = addDays(todayHere, dueIn - days);
    if (inspectedOn > todayHere) continue;
    const external = s.rule_type !== 'puwer' || rnd() < 0.3;
    const who = EXTERNAL[s.rule_type === 'loler' ? 0 : s.rule_type === 'pat' ? 2 : 1]!;
    await recordInspection(db, manager, {
      itemId: s.item_id,
      scheduleId: s.id,
      ruleType: s.rule_type as 'loler' | 'puwer' | 'pat' | 'calibration' | 'other',
      result: 'passed',
      inspectedOn,
      inspector: external ? { kind: 'external', ...who } : { kind: 'me' },
      notes: rnd() < 0.2 ? 'No defects found.' : null,
    });
    result.records += 1;
    if (dueIn < 0) result.overdue += 1;
    // Lifting gear keeps the thorough examination report; two of them have run out.
    if (s.rule_type === 'loler' && n % 3 === 0) {
      const expired = result.certificates < 2;
      const issued = expired ? addDays(todayHere, -400) : inspectedOn;
      await addCertificate(
        db,
        manager,
        {
          itemId: s.item_id,
          title: 'Thorough examination report',
          issuer: who.company,
          reference: `TE-${2024 + (n % 3)}-${String(1000 + n).slice(1)}`,
          issuedOn: issued,
          expiresOn: addDays(issued, 182),
        },
        reportPdf('Thorough examination report', item.tag, issued),
      );
      result.certificates += 1;
    }
  }

  // 2. Eight quarantined items: a failed result on an available item, spread over depots and
  // kinds, with a defect in plain words. The eighth comes from a failed pre-use check.
  const defects = [
    'Cable sheath split near the plug',
    'Guard missing',
    'Safety latch bent on the hook',
    'Sling cover cut, core showing',
    'Stile cracked below the third rung',
    'Webbing frayed at the dorsal D-ring',
    'Calibration out of tolerance',
    'Trigger sticks',
  ];
  const quarantineable = [...byItem.entries()]
    .filter(([, i]) => !i.retiredReason && !i.kitTag && !i.isKit && i.kind !== 'plant')
    .map(([id, i]) => ({ id, item: i }));
  const status = async (id: string) =>
    (
      await ctx.pool.query<{ status: string }>('SELECT status FROM register.items WHERE id = $1', [
        id,
      ])
    ).rows[0]!.status;
  let q = 0;
  for (let k = 13; q < 7 && k < quarantineable.length; k += 29) {
    const { id, item } = quarantineable[k]!;
    if ((await status(id)) !== 'available') continue;
    await recordInspection(db, manager, {
      itemId: id,
      ruleType:
        item.kind === 'lifting_gear'
          ? 'loler'
          : item.kind === 'test_instrument'
            ? 'calibration'
            : 'puwer',
      result: 'failed',
      inspectedOn: addDays(todayHere, -Math.floor(rnd() * 20)),
      inspector: rnd() < 0.5 ? { kind: 'me' } : { kind: 'external', ...EXTERNAL[0]! },
      defectNotes: defects[q]!,
    });
    result.records += 1;
    q += 1;
  }
  // The pre-use failure: an operative answering the checklist at check-out.
  for (let k = 7; q < 8 && k < quarantineable.length; k += 31) {
    const { id, item } = quarantineable[k]!;
    if (item.kind !== 'power_tool' || (await status(id)) !== 'available') continue;
    const op = await actorFor(operatives[k % operatives.length]!);
    await recordPreUseCheck(db, op, {
      itemId: id,
      answers: [
        { line: 'Cable and plug undamaged', ok: true },
        { line: 'Guards and handles secure', ok: true },
        { line: 'Switch and trigger work', ok: false },
        { line: 'No cracks in the casing', ok: true },
      ],
      defectNotes: defects[7]!,
      occurredAt: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
    });
    result.records += 1;
    q += 1;
  }
  result.quarantined = q;

  // 3. Pre-use checks passed over the last fortnight, by the people who use the kit.
  const powerTools = quarantineable.filter(({ item }) => item.kind === 'power_tool');
  for (let k = 0; k < Math.min(40, powerTools.length); k += 2) {
    const { id } = powerTools[k]!;
    if ((await status(id)) === 'quarantined') continue;
    const op = await actorFor(operatives[k % operatives.length]!);
    await recordPreUseCheck(db, op, {
      itemId: id,
      answers: [
        'Cable and plug undamaged',
        'Guards and handles secure',
        'Switch and trigger work',
        'No cracks in the casing',
      ].map((line) => ({ line, ok: true })),
      occurredAt: new Date(
        now.getTime() - Math.floor(rnd() * 14) * 86_400_000 - 3_600_000,
      ).toISOString(),
    });
    result.records += 1;
  }
  return result;
}

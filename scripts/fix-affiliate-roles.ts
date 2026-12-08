/**
 * One-off: give every affiliate applicant who is still a BUYER the AFFILIATE
 * role, and list ACTIVE affiliates that no admin ever approved.
 *
 *   npx tsx scripts/fix-affiliate-roles.ts            # dry run (prints only)
 *   npx tsx scripts/fix-affiliate-roles.ts --apply    # write role changes
 *   npx tsx scripts/fix-affiliate-roles.ts --apply --unapprove
 *        # also move ACTIVE-but-never-approved affiliates back to PENDING
 */
import { PrismaClient } from '../src/generated/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const unapprove = process.argv.includes('--unapprove');

async function main() {
  const buyers = await prisma.affiliate.findMany({
    where: { status: { in: ['PENDING', 'ACTIVE', 'PAUSED'] }, user: { role: 'BUYER' } },
    select: { id: true, status: true, user: { select: { id: true, email: true } } },
  });
  console.log(`Affiliate applicants still on the BUYER role: ${buyers.length}`);
  for (const a of buyers) console.log(`  ${a.user.email}  (${a.status})`);

  const unapproved = await prisma.affiliate.findMany({
    where: { status: 'ACTIVE', approvedAt: null },
    select: { id: true, user: { select: { email: true } } },
  });
  console.log(`ACTIVE affiliates with no admin approval on record: ${unapproved.length}`);
  for (const a of unapproved) console.log(`  ${a.user.email}`);

  if (!apply) {
    console.log('\nDry run. Re-run with --apply to write changes.');
    return;
  }

  const res = await prisma.user.updateMany({
    where: { id: { in: buyers.map(a => a.user.id) }, role: 'BUYER' },
    data: { role: 'AFFILIATE' },
  });
  console.log(`Set AFFILIATE role on ${res.count} users.`);

  if (unapprove && unapproved.length) {
    const r = await prisma.affiliate.updateMany({
      where: { id: { in: unapproved.map(a => a.id) } },
      data: { status: 'PENDING' },
    });
    console.log(`Moved ${r.count} unapproved affiliates back to PENDING.`);
  }
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

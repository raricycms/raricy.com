import { planReactiveV010Migration, applyReactiveV010Migration } from '../src/lib/reactive/migrate-v010';
import { prisma } from '../src/lib/db';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--apply') || args.filter((arg) => arg === '--apply').length > 1) {
  throw new Error('Usage: npm run reactive:migrate-v010 -- [--apply]');
}

try {
  const plan = await planReactiveV010Migration();
  console.log(JSON.stringify({ alreadyApplied: plan.alreadyApplied, count: plan.rows.length, blockers: plan.blockers }));
  if (plan.blockers.length) process.exitCode = 1;
  else if (args.includes('--apply') && !plan.alreadyApplied) {
    await applyReactiveV010Migration(plan);
    console.log('Source migration committed. Public search can be repaired separately with npm run search:rebuild.');
  }
} finally {
  await prisma.$disconnect();
}

/**
 * Gives the App Store / Google Play review account a conversation to look at.
 *
 *   npm run review:chat -- +998XXXXXXXXX
 *
 * The number belongs to a real team member who already signed in to the app: the greeting is sent from
 * their account and they can answer the reviewer. Run after the server started with REVIEW_PHONE in .env.
 */
import { PrismaClient } from '@prisma/client';
import * as dotenv from 'dotenv';
import { normalizePhone } from '../src/common/utils/phone';

dotenv.config();
const prisma = new PrismaClient();
const GREETING = "Assalomu alaykum! Domera'ga xush kelibsiz. Savolingiz bo'lsa, shu yerga yozing.";

async function findUser(rawPhone: string | undefined, what: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new Error(`${what}: phone number is missing or invalid`);
  const user = await prisma.user.findFirst({ where: { phone: { in: [phone, phone.slice(1)] } } });
  if (!user) throw new Error(`${what}: there is no account with this number yet`);
  return user;
}

async function main() {
  const reviewer = await findUser(process.env.REVIEW_PHONE, 'REVIEW_PHONE');
  const partner = await findUser(process.argv[2], 'Team member');
  if (reviewer.id === partner.id) throw new Error('The team member must be another account');

  const pair = [reviewer.id, partner.id];
  const existing = await prisma.conversation.findFirst({
    where: { AND: pair.map((userId) => ({ participants: { some: { userId } } })) },
    include: { messages: { take: 1 } },
  });
  if (existing?.messages.length) {
    console.log('The conversation already exists');
    return;
  }
  const conversation =
    existing ??
    (await prisma.conversation.create({ data: { participants: { create: pair.map((userId) => ({ userId })) } } }));
  await prisma.message.create({
    data: { conversationId: conversation.id, senderId: partner.id, content: GREETING },
  });
  console.log('Conversation created');
}

main()
  .catch((e) => {
    console.error(`FAILED: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

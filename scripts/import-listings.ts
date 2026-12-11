/**
 * Adds real listings (with photos) from a JSON file. Safe to run again: existing ones are skipped.
 *
 *   npm run listings:import -- listings/listings.json            # only checks the file, changes nothing
 *   npm run listings:import -- listings/listings.json --apply    # writes to the database and uploads/
 *
 * Format: docs/listings.example.json. Photo paths are relative to the JSON file.
 * ownerPhone must be the seller's real number: a USER account is created for it if there is none,
 * and the seller signs in to it with an SMS code. Publish only with the seller's consent and own photos.
 */
import 'reflect-metadata';
import { PrismaClient, PropertyStatus, Role } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { randomUUID } from 'crypto';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { normalizePhone } from '../src/common/utils/phone';
import { CreatePropertyDto } from '../src/properties/dto/create-property.dto';
import { detectImageExtension, MAX_IMAGE_SIZE } from '../src/uploads/uploads.service';

dotenv.config();
const prisma = new PrismaClient();

const MIN_PHOTOS = 2;
const MIN_LISTINGS = 15;

interface Listing {
  dto: CreatePropertyDto;
  phone: string;
  ownerName: string;
  photos: { file: string; ext: string }[];
}

function parse(raw: any, dir: string): { listing: Listing; problems: string[] } {
  const { ownerPhone, ownerName, photos, ...rest } = raw ?? {};
  const problems: string[] = [];

  const dto = plainToInstance(CreatePropertyDto, rest);
  for (const error of validateSync(dto, { whitelist: true, forbidNonWhitelisted: true })) {
    problems.push(...Object.values(error.constraints ?? {}));
  }
  const phone = normalizePhone(ownerPhone);
  if (!phone) problems.push('ownerPhone is missing or invalid');
  if (!ownerName?.trim()) problems.push('ownerName is missing');
  if (!(dto.price > 0)) problems.push('price must be above 0');

  const found: Listing['photos'] = [];
  if (!Array.isArray(photos) || photos.length < MIN_PHOTOS) {
    problems.push(`at least ${MIN_PHOTOS} photos are needed`);
  } else {
    for (const photo of photos) {
      const file = path.resolve(dir, String(photo));
      if (!fs.existsSync(file)) {
        problems.push(`photo not found: ${photo}`);
        continue;
      }
      const ext = detectImageExtension(fs.readFileSync(file));
      if (!ext) problems.push(`not a JPEG, PNG or WebP photo: ${photo}`);
      else if (fs.statSync(file).size > MAX_IMAGE_SIZE) problems.push(`photo is larger than 5MB: ${photo}`);
      else found.push({ file, ext });
    }
  }
  return { listing: { dto, phone, ownerName: ownerName?.trim(), photos: found }, problems };
}

async function add({ dto, phone, ownerName, photos }: Listing): Promise<boolean> {
  const owner =
    (await prisma.user.findFirst({ where: { phone: { in: [phone, phone.slice(1)] } } })) ??
    (await prisma.user.create({ data: { phone, name: ownerName, role: Role.USER } }));
  if (!owner.name?.trim()) await prisma.user.update({ where: { id: owner.id }, data: { name: ownerName } });

  const same = { ownerId: owner.id, title: dto.title, address: dto.address };
  if (await prisma.property.findFirst({ where: same })) return false;

  const uploadDir = path.join(process.cwd(), 'uploads', 'properties');
  fs.mkdirSync(uploadDir, { recursive: true });
  const images = photos.map(({ file, ext }, i) => {
    const name = `${randomUUID()}${ext}`;
    fs.copyFileSync(file, path.join(uploadDir, name));
    return { url: `/uploads/properties/${name}`, sortOrder: i, isPrimary: i === 0 };
  });
  await prisma.property.create({ data: { ...dto, ownerId: owner.id, images: { create: images } } });
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) throw new Error('Usage: npm run listings:import -- <file.json> [--apply]');

  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(rows)) throw new Error('The file must contain a JSON array');
  const parsed = rows.map((row) => parse(row, path.dirname(path.resolve(file))));

  const bad = parsed.filter((p) => p.problems.length);
  parsed.forEach((p, i) =>
    p.problems.forEach((problem) => console.log(`PROBLEM  #${i + 1} ${p.listing.dto.title ?? ''}: ${problem}`)),
  );
  console.log(`${rows.length} listings in the file, ${bad.length} with problems`);
  if (bad.length) process.exit(1);
  if (!apply) {
    console.log('Check only: nothing was changed. Add --apply to import.');
    return;
  }

  let added = 0;
  for (const { listing } of parsed) {
    const created = await add(listing);
    if (created) added += 1;
    console.log(`${created ? 'ADDED   ' : 'EXISTS  '} ${listing.dto.title}`);
  }

  const visible = { status: PropertyStatus.AVAILABLE, isHidden: false, owner: { isActive: true } };
  const total = await prisma.property.count({ where: visible });
  const purposes = await prisma.property.findMany({ where: visible, distinct: ['purpose'], select: { purpose: true } });
  console.log(`Added ${added}. Visible in the app now: ${total} (${purposes.map((p) => p.purpose).join(', ')})`);
  if (total < MIN_LISTINGS) console.log(`WARNING: the stores need at least ${MIN_LISTINGS}`);
}

main()
  .catch((e) => {
    console.error(`FAILED: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

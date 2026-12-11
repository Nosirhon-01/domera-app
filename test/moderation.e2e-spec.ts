import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { AdminNotifierService } from '../src/reports/admin-notifier.service';
import { bearer, createTestApp, createUser, Http, login, resetDb } from './utils';

type Session = { id: string; token: string; refreshToken: string; email: string };

describe('Reports, blocks, moderation, owner (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: Http;
  let notified: jest.SpyInstance;
  let a: Session;
  let b: Session;
  let admin: Session;

  const session = async (role: Role = Role.USER): Promise<Session> => {
    const u = await createUser(prisma, { role });
    const s = await login(http, u.email!);
    return { id: u.id, token: s.accessToken, refreshToken: s.refreshToken, email: u.email! };
  };
  const newListing = async (owner: Session) =>
    (
      await http()
        .post('/api/properties')
        .set(bearer(owner.token))
        .send({ title: 'Ofis', description: 'x', propertyType: 'OFFICE', purpose: 'RENT', price: 1, area: 1, address: 'T' })
        .expect(201)
    ).body.data;
  const get = async (path: string, token?: string) => {
    const req = http().get(path);
    return (await (token ? req.set(bearer(token)) : req).expect(200)).body.data;
  };
  const ids = async (path: string, token?: string) => (await get(path, token)).items.map((i: any) => i.id);
  const report = (s: Session, body: object) => http().post('/api/reports').set(bearer(s.token)).send(body);
  const block = (s: Session, userId: string) => http().post('/api/blocks').set(bearer(s.token)).send({ userId });
  const chat = async (from: Session, to: Session) =>
    (await http().post('/api/conversations').set(bearer(from.token)).send({ participantId: to.id }).expect(201)).body.data;
  const write = (s: Session, conversationId: string) =>
    http().post(`/api/conversations/${conversationId}/messages`).set(bearer(s.token)).send({ content: 'salom' });

  beforeAll(async () => {
    ({ app, prisma, http } = await createTestApp());
  });
  beforeEach(async () => {
    await resetDb(prisma);
    notified = jest.spyOn(app.get(AdminNotifierService), 'newReport').mockResolvedValue();
    a = await session();
    b = await session();
    admin = await session(Role.ADMIN);
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  describe('owner and sellers', () => {
    it('listing responses contain the owner contract; an unnamed owner gets a placeholder name', async () => {
      const p = await newListing(b);
      await prisma.user.update({ where: { id: b.id }, data: { name: null, phone: '+998901234567' } });
      const expected = { id: b.id, name: 'Foydalanuvchi', phone: '+998901234567', avatar: null, isVerified: false };
      expect((await get(`/api/properties/${p.id}`)).owner).toMatchObject(expected);
      expect((await get('/api/properties')).items[0].owner).toMatchObject(expected);
    });

    it('a USER is listed as a seller only with an active listing', async () => {
      expect(await ids('/api/agents')).toEqual([]);
      await http().get(`/api/agents/${b.id}`).expect(404);
      const p = await newListing(b);
      expect(await ids('/api/agents')).toEqual([b.id]);
      expect((await get(`/api/agents/${b.id}`)).propertiesCount).toBe(1);
      await http().patch(`/api/properties/${p.id}`).set(bearer(b.token)).send({ status: 'SOLD' }).expect(200);
      expect(await ids('/api/agents')).toEqual([]);
      // Changing another field must not reset the status
      await http().patch(`/api/properties/${p.id}`).set(bearer(b.token)).send({ price: 5 }).expect(200);
      expect(await prisma.property.findUnique({ where: { id: p.id } })).toMatchObject({ status: 'SOLD', price: 5 });
    });
  });

  describe('POST /reports', () => {
    it('401 without a token', () => http().post('/api/reports').expect(401));

    it('201, then 200 for the same target without a new record; admins are notified once', async () => {
      const p = await newListing(b);
      const body = { targetType: 'PROPERTY', targetId: p.id, reason: 'FRAUD', comment: 'yolg‘on' };
      const first = await report(a, body).expect(201);
      expect(first.body).toMatchObject({ success: true, data: { targetId: p.id, reason: 'FRAUD', status: 'NEW' } });
      const second = await report(a, { ...body, reason: 'SPAM' }).expect(200);
      expect(second.body.data.id).toBe(first.body.data.id);
      expect(await prisma.report.count()).toBe(1);
      expect(notified).toHaveBeenCalledTimes(1);
      await report(admin, body).expect(201); // another reporter
    });

    it('parallel duplicates create one record', async () => {
      const body = { targetType: 'USER', targetId: b.id, reason: 'SPAM' };
      const codes = (await Promise.all([1, 2, 3].map(() => report(a, body)))).map((r) => r.status);
      expect(codes.filter((c) => c === 201)).toHaveLength(1);
      expect(codes.filter((c) => c === 200)).toHaveLength(2);
    });

    it('404 "Target not found", 400 for bad input', async () => {
      for (const targetType of ['PROPERTY', 'USER', 'MESSAGE']) {
        const res = await report(a, { targetType, targetId: randomUUID(), reason: 'SPAM' }).expect(404);
        expect(res.body.message).toBe('Target not found');
      }
      await report(a, { targetType: 'X', targetId: b.id, reason: 'SPAM' }).expect(400);
      await report(a, { targetType: 'USER', targetId: b.id, reason: 'X' }).expect(400);
      await report(a, { targetType: 'USER', targetId: 'x', reason: 'SPAM' }).expect(400);
      await report(a, { targetType: 'USER', targetId: b.id, reason: 'SPAM', comment: 'x'.repeat(501) }).expect(400);
    });

    it('a message can be reported only by a participant', async () => {
      const c = await chat(a, b);
      const m = (await write(b, c.id).expect(201)).body.data;
      const body = { targetType: 'MESSAGE', targetId: m.id, reason: 'OFFENSIVE' };
      await report(await session(), body).expect(404);
      await report(a, body).expect(201);
      expect((await prisma.report.findFirstOrThrow()).targetUserId).toBe(b.id);
    });
  });

  describe('admin notification (Telegram)', () => {
    const data = { id: 'r1', targetType: 'USER', targetId: 'u1', targetUserId: 'u1', reason: 'SPAM', comment: null } as any;

    it('sends the message and survives failures without leaking the token', async () => {
      notified.mockRestore();
      const notifier = app.get(AdminNotifierService);
      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as any);
      await notifier.newReport(data); // not configured
      expect(fetchMock).not.toHaveBeenCalled();

      const config = app.get(ConfigService);
      const env = { TELEGRAM_BOT_TOKEN: 'secret-token', TELEGRAM_ADMIN_CHAT_ID: '-100' };
      jest.spyOn(config, 'get').mockImplementation(((k: string) => env[k]) as any);
      await notifier.newReport(data);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({ chat_id: '-100' });

      const errors = jest.spyOn((notifier as any).logger, 'error').mockImplementation();
      jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => fn()) as any);
      fetchMock.mockRejectedValue(new Error('https://api.telegram.org/botsecret-token failed'));
      await expect(notifier.newReport(data)).resolves.toBeUndefined();
      expect(errors).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(errors.mock.calls)).not.toContain('secret-token');
    });
  });

  describe('blocks', () => {
    it('401 without a token; add, repeat, list, remove', async () => {
      await http().get('/api/blocks').expect(401);
      await http().post('/api/blocks').expect(401);
      await block(a, a.id).expect(400);
      await block(a, randomUUID()).expect(404);
      await block(a, b.id).expect(201);
      await block(a, b.id).expect(201);
      const name = (await prisma.user.findUniqueOrThrow({ where: { id: b.id } })).name;
      expect(await get('/api/blocks', a.token)).toEqual({
        items: [{ user: { id: b.id, name }, createdAt: expect.any(String) }],
      });
      expect((await get('/api/blocks', b.token)).items).toEqual([]);
      await http().delete(`/api/blocks/${b.id}`).set(bearer(a.token)).expect(200);
      await http().delete(`/api/blocks/${b.id}`).set(bearer(a.token)).expect(200);
      expect((await get('/api/blocks', a.token)).items).toEqual([]);
    });

    it("B disappears from A's lists only; totals match; nobody else is affected", async () => {
      const p = await newListing(b);
      const own = await newListing(a);
      const c = await chat(a, b);
      await http().post(`/api/favorites/${p.id}`).set(bearer(a.token)).expect(201);
      await block(a, b.id).expect(201);

      const list = await get('/api/properties', a.token);
      expect(list.items.map((i: any) => i.id)).toEqual([own.id]);
      expect(list.meta.total).toBe(1);
      expect(await ids('/api/agents', a.token)).toEqual([a.id]);
      expect(await ids('/api/favorites', a.token)).toEqual([]);
      expect(await ids('/api/conversations', a.token)).toEqual([]);

      expect(await ids('/api/properties')).toHaveLength(2); // anonymous
      expect(await ids('/api/properties', 'garbage')).toHaveLength(2); // bad token: still public
      expect(await ids('/api/properties', b.token)).toHaveLength(2);
      expect(await ids('/api/conversations', b.token)).toEqual([c.id]);

      await http().delete(`/api/blocks/${b.id}`).set(bearer(a.token)).expect(200);
      expect(await ids('/api/properties', a.token)).toHaveLength(2);
      expect(await ids('/api/conversations', a.token)).toEqual([c.id]);
    });

    it('an expired token still filters, a forged one does not', async () => {
      await newListing(b);
      await block(a, b.id).expect(201);
      const sign = (secret: string) => new JwtService({}).sign({ sub: a.id }, { secret, expiresIn: -60 });
      expect(await ids('/api/properties', sign(process.env.JWT_ACCESS_SECRET!))).toEqual([]);
      expect(await ids('/api/properties', sign('forged'))).toHaveLength(1);
      await http().get('/api/blocks').set(bearer(sign(process.env.JWT_ACCESS_SECRET!))).expect(401);
    });

    it('neither side can write (403), until unblocked', async () => {
      const c = await chat(a, b);
      await block(a, b.id).expect(201);
      for (const [from, to] of [[a, b], [b, a]]) {
        await write(from, c.id).expect(403);
        await http().post('/api/conversations').set(bearer(from.token)).send({ participantId: to.id }).expect(403);
      }
      expect(await prisma.message.count()).toBe(0);
      await http().delete(`/api/blocks/${b.id}`).set(bearer(a.token)).expect(200);
      await write(b, c.id).expect(201);
    });
  });

  describe('admin', () => {
    const patch = (s: Session, path: string, body: object) => http().patch(`/api/admin/${path}`).set(bearer(s.token)).send(body);

    it('is closed to ordinary users', async () => {
      await http().get('/api/admin/reports').expect(401);
      await http().get('/api/admin/reports').set(bearer(a.token)).expect(403);
      await patch(a, `users/${b.id}/blocked`, { blocked: true }).expect(403);
      await patch(a, `properties/${randomUUID()}/hidden`, { hidden: true }).expect(403);
    });

    it('lists and closes reports', async () => {
      const p = await newListing(b);
      const r = (await report(a, { targetType: 'PROPERTY', targetId: p.id, reason: 'FRAUD' }).expect(201)).body.data;
      const list = await get('/api/admin/reports?status=NEW', admin.token);
      expect(list.meta.total).toBe(1);
      expect(list.items[0]).toMatchObject({ id: r.id, targetUserId: b.id, reporter: { id: a.id }, target: { title: 'Ofis' } });
      await patch(admin, `reports/${r.id}`, { status: 'RESOLVED' }).expect(200);
      expect((await get('/api/admin/reports?status=NEW', admin.token)).items).toEqual([]);
      await patch(admin, `reports/${randomUUID()}`, { status: 'RESOLVED' }).expect(404);
      await patch(admin, `reports/${r.id}`, { status: 'X' }).expect(400);
    });

    it('hides a listing; its owner cannot show it again', async () => {
      const p = await newListing(b);
      await http().post(`/api/favorites/${p.id}`).set(bearer(a.token)).expect(201);
      await patch(admin, `properties/${p.id}/hidden`, { hidden: true }).expect(200);
      expect(await ids('/api/properties')).toEqual([]);
      expect(await ids('/api/properties?status=AVAILABLE', b.token)).toEqual([]);
      expect(await ids('/api/favorites', a.token)).toEqual([]);
      await http().get(`/api/properties/${p.id}`).expect(404);
      await http().patch(`/api/properties/${p.id}`).set(bearer(b.token)).send({ isHidden: false }).expect(400);
      await http().patch(`/api/properties/${p.id}`).set(bearer(b.token)).send({ status: 'AVAILABLE' }).expect(200);
      expect(await ids('/api/properties')).toEqual([]);
      await patch(admin, `properties/${p.id}/hidden`, { hidden: false }).expect(200);
      expect(await ids('/api/properties')).toEqual([p.id]);
    });

    it('blocks an account: tokens die, no sign-in, listings gone; role kept; can be undone', async () => {
      const agent = await session(Role.AGENT);
      const p = await newListing(agent);
      await patch(admin, `users/${agent.id}/blocked`, { blocked: true }).expect(200);

      await http().get('/api/auth/me').set(bearer(agent.token)).expect(401);
      await http().post('/api/auth/refresh').send({ refreshToken: agent.refreshToken }).expect(401);
      expect(await ids('/api/properties')).toEqual([]);
      await http().get(`/api/properties/${p.id}`).expect(404);
      expect(await ids('/api/agents')).toEqual([]);

      await patch(admin, `users/${agent.id}/blocked`, { blocked: false }).expect(200);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: agent.id } })).role).toBe(Role.AGENT);
      expect(await ids('/api/properties')).toEqual([p.id]);
      await http().post('/api/auth/refresh').send({ refreshToken: agent.refreshToken }).expect(401); // old session stays dead
    });

    it('protects staff accounts', async () => {
      const manager = await session(Role.MANAGER);
      await patch(admin, `users/${admin.id}/blocked`, { blocked: true }).expect(400);
      await patch(manager, `users/${admin.id}/blocked`, { blocked: true }).expect(403);
      await patch(manager, `users/${a.id}/blocked`, { blocked: true }).expect(200);
    });
  });
});

/**
 * Cadastro pelo painel admin (Sprint 2) contra o PostGIS real.
 * Critério: a equipe cadastra fornecedor e oferta, que só ficam públicos após a moderação.
 */
import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AdminProvider } from '@lume/types';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { migrate } from '../src/database/migrate';
import { configureApp } from '../src/setup';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://lume:lume@localhost:5432/lume';
process.env.DATABASE_URL = DATABASE_URL;
const TOKEN = 'token-de-teste-e2e-0123456789abcdef';
process.env.ADMIN_API_TOKEN = TOKEN;

describe('Admin: fornecedores e ofertas (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let categoryId: string;
  const tag = `e2e-${Date.now()}`;
  const api = () => request(app.getHttpServer());
  const auth = { Authorization: `Bearer ${TOKEN}` };

  beforeAll(async () => {
    await migrate(DATABASE_URL, () => undefined);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    pool = new Pool({ connectionString: DATABASE_URL });
    categoryId = (await pool.query(`SELECT id FROM categories WHERE slug = 'mercado'`)).rows[0].id;
  });

  afterAll(async () => {
    await pool?.end();
    await app?.close();
  });

  it('exige o token de administrador', async () => {
    await api().get('/v1/admin/providers').expect(401);
    await api().get('/v1/admin/providers').set({ Authorization: 'Bearer errado' }).expect(401);
    await api().post('/v1/admin/providers').send({ kind: 'BUSINESS', displayName: 'X' }).expect(401);
  });

  it('cadastra fornecedor PENDING, com endereço e oferta, fora do público', async () => {
    const created = await api()
      .post('/v1/admin/providers')
      .set(auth)
      .send({ kind: 'BUSINESS', displayName: `  Quitanda ${tag} `, phone: '+55 (11) 91234-5678', whatsapp: '55 11 91234-5678' })
      .expect(201);
    const p: AdminProvider = created.body;
    expect(p).toMatchObject({
      displayName: `Quitanda ${tag}`,
      status: 'PENDING',
      phone: '+5511912345678',
      whatsapp: '5511912345678',
      description: null,
      locations: [],
      listings: [],
    });

    const loc = await api()
      .post(`/v1/admin/providers/${p.id}/locations`)
      .set(auth)
      .send({ address: 'Rua Teste, 1', lat: -23.59, lng: -46.63 })
      .expect(201);
    expect(loc.body.location).toEqual({ lat: -23.59, lng: -46.63 });

    const listing = await api()
      .post(`/v1/admin/providers/${p.id}/listings`)
      .set(auth)
      .send({ categoryId, title: 'Entrega de frutas', mode: 'DELIVERY' })
      .expect(201);
    expect(listing.body).toMatchObject({
      providerId: p.id,
      status: 'PENDING',
      category: { slug: 'mercado' },
      coverage: [],
    });

    // Pendente: invisível no app.
    await api().get(`/v1/listings/${listing.body.id}`).expect(404);

    const detail = await api().get(`/v1/admin/providers/${p.id}`).set(auth).expect(200);
    expect(detail.body.locations).toHaveLength(1);
    expect(detail.body.listings.map((l: { title: string }) => l.title)).toEqual(['Entrega de frutas']);

    const audit = await pool.query(`SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at`, [p.id]);
    expect(audit.rows.map((r) => r.action)).toEqual(['provider.create', 'provider_location.create']);
  });

  it('valida dados de entrada', async () => {
    const post = (body: object) => api().post('/v1/admin/providers').set(auth).send(body);
    await post({ kind: 'BUSINESS', displayName: 'A' }).expect(400); // nome curto
    await post({ kind: 'LOJA', displayName: 'Válido' }).expect(400);
    await post({ kind: 'BUSINESS', displayName: 'Válido', whatsapp: '+55 11 9' }).expect(400);
    await post({ kind: 'BUSINESS', displayName: 'Válido', status: 'APPROVED' }).expect(400); // não aceita status
    const p = (await post({ kind: 'BUSINESS', displayName: `Valida ${tag}` }).expect(201)).body;
    await api()
      .post(`/v1/admin/providers/${p.id}/listings`)
      .set(auth)
      .send({ categoryId: '00000000-0000-4000-8000-000000000000', title: 'Oferta', mode: 'DELIVERY' })
      .expect(400); // categoria inexistente
    await api().patch(`/v1/admin/providers/${p.id}`).set(auth).send({ displayName: null }).expect(400);
  });

  it('edita, filtra e exclui', async () => {
    const p = (
      await api().post('/v1/admin/providers').set(auth).send({ kind: 'PROFESSIONAL', displayName: `Encanador ${tag}`, description: 'x' })
    ).body;
    const edited = await api()
      .patch(`/v1/admin/providers/${p.id}`)
      .set(auth)
      .send({ displayName: `Encanador São João ${tag}`, description: '' })
      .expect(200);
    expect(edited.body).toMatchObject({ displayName: `Encanador São João ${tag}`, description: null, status: 'PENDING' });

    const found = await api().get(`/v1/admin/providers?q=sao%20joao%20${tag}&status=PENDING`).set(auth).expect(200);
    expect(found.body.total).toBe(1);
    expect(found.body.items[0].id).toBe(p.id);
    const none = await api().get(`/v1/admin/providers?q=%25${tag}`).set(auth).expect(200);
    expect(none.body.total).toBe(0); // "%" é literal, não curinga

    await api().delete(`/v1/admin/providers/${p.id}`).set(auth).expect(204);
    await api().get(`/v1/admin/providers/${p.id}`).set(auth).expect(404);
    await api().delete(`/v1/admin/providers/${p.id}`).set(auth).expect(404);
  });
});

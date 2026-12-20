import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminCoverageArea,
  AdminListing,
  AdminProvider,
  AdminProviderLocation,
  AdminProviderSummary,
  ModerationStatus,
  Page,
  ProviderKind,
  ServiceMode,
} from '@lume/types';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../database/database.module';
import type {
  CreateListingDto,
  CreateLocationDto,
  CreateProviderDto,
  ListProvidersQueryDto,
  UpdateListingDto,
  UpdateProviderDto,
} from './admin.dto';

/** Colunas editáveis: campo do DTO → coluna, e se aceita null. */
type Columns = Record<string, { column: string; nullable: boolean }>;

const PROVIDER_COLUMNS: Columns = {
  kind: { column: 'kind', nullable: false },
  displayName: { column: 'display_name', nullable: false },
  description: { column: 'description', nullable: true },
  phone: { column: 'phone', nullable: true },
  whatsapp: { column: 'whatsapp', nullable: true },
};

const LISTING_COLUMNS: Columns = {
  categoryId: { column: 'category_id', nullable: false },
  title: { column: 'title', nullable: false },
  description: { column: 'description', nullable: true },
  mode: { column: 'mode', nullable: false },
};

/** Monta o SET de um UPDATE só com os campos enviados. Parâmetros começam em $2 ($1 é o id). */
export function buildUpdate(dto: object, columns: Columns): { set: string; values: unknown[]; fields: string[] } {
  const parts: string[] = [];
  const values: unknown[] = [];
  const fields: string[] = [];
  for (const [field, value] of Object.entries(dto)) {
    const col = columns[field];
    if (!col || value === undefined) continue;
    if (value === null && !col.nullable) throw new BadRequestException(`${field} não pode ser vazio`);
    values.push(value);
    parts.push(`${col.column} = $${values.length + 1}`);
    fields.push(field);
  }
  return { set: parts.join(', '), values, fields };
}

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : d);

@Injectable()
export class AdminCatalogService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /* ---------- Fornecedores ---------- */

  async listProviders(q: ListProvidersQueryDto): Promise<Page<AdminProviderSummary>> {
    const name = q.q?.trim() ? `%${q.q.trim().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : null;
    const where = `p.deleted_at IS NULL
         AND ($1::moderation_status IS NULL OR p.status = $1)
         AND ($2::text IS NULL OR lume_normalize(p.display_name) LIKE lume_normalize($2))`;
    const [page, count] = await Promise.all([
      this.pool.query<{
      id: string;
      kind: ProviderKind;
      display_name: string;
      status: ModerationStatus;
      listing_count: number;
      pending_listing_count: number;
      created_at: Date;
      updated_at: Date;
    }>(
        `SELECT p.id, p.kind, p.display_name, p.status, p.created_at, p.updated_at,
                count(l.id)::int AS listing_count,
                count(l.id) FILTER (WHERE l.status = 'PENDING')::int AS pending_listing_count
         FROM providers p
         LEFT JOIN listings l ON l.provider_id = p.id AND l.deleted_at IS NULL
         WHERE ${where}
         GROUP BY p.id
         ORDER BY p.updated_at DESC, p.id
         LIMIT $3 OFFSET $4`,
        [q.status ?? null, name, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      this.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM providers p WHERE ${where}`, [
        q.status ?? null,
        name,
      ]),
    ]);
    return {
      items: page.rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        displayName: r.display_name,
        status: r.status,
        listingCount: r.listing_count,
        pendingListingCount: r.pending_listing_count,
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      })),
      page: q.page,
      pageSize: q.pageSize,
      total: count.rows[0].n,
    };
  }

  async getProvider(id: string): Promise<AdminProvider> {
    const { rows } = await this.pool.query<{
      id: string;
      kind: ProviderKind;
      display_name: string;
      description: string | null;
      phone: string | null;
      whatsapp: string | null;
      status: ModerationStatus;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, kind, display_name, description, phone, whatsapp, status, created_at, updated_at
       FROM providers WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    const p = rows[0];
    if (!p) throw new NotFoundException('Fornecedor não encontrado');
    const [locations, listings] = await Promise.all([this.locations(id), this.listings({ providerId: id })]);
    return {
      id: p.id,
      kind: p.kind,
      displayName: p.display_name,
      description: p.description,
      phone: p.phone,
      whatsapp: p.whatsapp,
      status: p.status,
      createdAt: iso(p.created_at),
      updatedAt: iso(p.updated_at),
      locations,
      listings,
    };
  }

  /** Todo fornecedor novo começa PENDING: só aparece ao público depois da moderação. */
  async createProvider(dto: CreateProviderDto): Promise<AdminProvider> {
    const id = await this.tx(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO providers (kind, display_name, description, phone, whatsapp, status, source)
         VALUES ($1, $2, $3, $4, $5, 'PENDING', 'ADMIN') RETURNING id`,
        [dto.kind, dto.displayName, dto.description ?? null, dto.phone ?? null, dto.whatsapp ?? null],
      );
      await audit(c, 'provider.create', 'provider', rows[0].id);
      return rows[0].id;
    });
    return this.getProvider(id);
  }

  async updateProvider(id: string, dto: UpdateProviderDto): Promise<AdminProvider> {
    const { set, values, fields } = buildUpdate(dto, PROVIDER_COLUMNS);
    if (fields.length > 0) {
      await this.tx(async (c) => {
        const { rowCount } = await c.query(
          `UPDATE providers SET ${set} WHERE id = $1 AND deleted_at IS NULL`,
          [id, ...values],
        );
        if (!rowCount) throw new NotFoundException('Fornecedor não encontrado');
        await audit(c, 'provider.update', 'provider', id, { fields });
      });
    }
    return this.getProvider(id);
  }

  /** Exclusão lógica: some do público e do painel, mas o histórico (contatos, auditoria) fica. */
  async deleteProvider(id: string): Promise<void> {
    await this.tx(async (c) => {
      const { rowCount } = await c.query(
        `UPDATE providers SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!rowCount) throw new NotFoundException('Fornecedor não encontrado');
      await c.query(`UPDATE listings SET deleted_at = now() WHERE provider_id = $1 AND deleted_at IS NULL`, [id]);
      await audit(c, 'provider.delete', 'provider', id);
    });
  }

  /* ---------- Endereços do fornecedor ---------- */

  async addLocation(providerId: string, dto: CreateLocationDto): Promise<AdminProviderLocation> {
    const locId = await this.tx(async (c) => {
      await this.assertProvider(c, providerId);
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO provider_locations (provider_id, address, location)
         VALUES ($1, $2, ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography) RETURNING id`,
        [providerId, dto.address, dto.lat, dto.lng],
      );
      await audit(c, 'provider_location.create', 'provider', providerId);
      return rows[0].id;
    });
    return (await this.locations(providerId)).find((l) => l.id === locId)!;
  }

  async deleteLocation(providerId: string, locationId: string): Promise<void> {
    await this.tx(async (c) => {
      const { rowCount } = await c.query(
        `DELETE FROM provider_locations pl USING providers p
         WHERE pl.id = $2 AND pl.provider_id = $1 AND p.id = pl.provider_id AND p.deleted_at IS NULL`,
        [providerId, locationId],
      );
      if (!rowCount) throw new NotFoundException('Endereço não encontrado');
      await audit(c, 'provider_location.delete', 'provider', providerId);
    });
  }

  /* ---------- Ofertas ---------- */

  async getListing(id: string): Promise<AdminListing> {
    const [listing] = await this.listings({ listingId: id });
    if (!listing) throw new NotFoundException('Oferta não encontrada');
    return listing;
  }

  /** Oferta nova começa PENDING, mesmo se o fornecedor já estiver aprovado. */
  async createListing(providerId: string, dto: CreateListingDto): Promise<AdminListing> {
    const id = await this.tx(async (c) => {
      await this.assertProvider(c, providerId);
      await assertCategory(c, dto.categoryId);
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO listings (provider_id, category_id, title, description, mode, status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING') RETURNING id`,
        [providerId, dto.categoryId, dto.title, dto.description ?? null, dto.mode],
      );
      await audit(c, 'listing.create', 'listing', rows[0].id, { providerId });
      return rows[0].id;
    });
    return this.getListing(id);
  }

  async updateListing(id: string, dto: UpdateListingDto): Promise<AdminListing> {
    const { set, values, fields } = buildUpdate(dto, LISTING_COLUMNS);
    if (fields.length > 0) {
      await this.tx(async (c) => {
        if (dto.categoryId) await assertCategory(c, dto.categoryId);
        const { rowCount } = await c.query(
          `UPDATE listings l SET ${set} FROM providers p
           WHERE l.id = $1 AND l.deleted_at IS NULL AND p.id = l.provider_id AND p.deleted_at IS NULL`,
          [id, ...values],
        );
        if (!rowCount) throw new NotFoundException('Oferta não encontrada');
        await audit(c, 'listing.update', 'listing', id, { fields });
      });
    }
    return this.getListing(id);
  }

  async deleteListing(id: string): Promise<void> {
    await this.tx(async (c) => {
      const { rowCount } = await c.query(
        `UPDATE listings SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!rowCount) throw new NotFoundException('Oferta não encontrada');
      await audit(c, 'listing.delete', 'listing', id);
    });
  }

  /* ---------- Leitura interna ---------- */

  private async locations(providerId: string): Promise<AdminProviderLocation[]> {
    const { rows } = await this.pool.query<{ id: string; address: string; lat: number; lng: number }>(
      `SELECT id, address, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
       FROM provider_locations WHERE provider_id = $1 ORDER BY created_at, id`,
      [providerId],
    );
    return rows.map((r) => ({ id: r.id, address: r.address, location: { lat: r.lat, lng: r.lng } }));
  }

  /** Ofertas não excluídas de um fornecedor (ou uma só), com categoria e áreas de cobertura. */
  protected async listings(by: { providerId?: string; listingId?: string }): Promise<AdminListing[]> {
    const { rows } = await this.pool.query<{
      id: string;
      provider_id: string;
      title: string;
      description: string | null;
      mode: ServiceMode;
      status: ModerationStatus;
      created_at: Date;
      updated_at: Date;
      category_id: string;
      category_slug: string;
      category_name: string;
      coverage: (Omit<AdminCoverageArea, 'verifiedAt'> & { verifiedAt: string | null })[];
    }>(
      `SELECT l.id, l.provider_id, l.title, l.description, l.mode, l.status, l.created_at, l.updated_at,
              c.id AS category_id, c.slug AS category_slug, c.name AS category_name,
              coalesce((
                SELECT json_agg(json_build_object(
                  'id', ca.id,
                  'type', ca.type,
                  'radiusM', ca.radius_m,
                  'center', CASE WHEN ca.center IS NULL THEN NULL ELSE json_build_object(
                              'lat', ST_Y(ca.center::geometry), 'lng', ST_X(ca.center::geometry)) END,
                  'polygon', ST_AsGeoJSON(ca.polygon, 6)::json,
                  'community', CASE WHEN cm.id IS NULL THEN NULL
                                    ELSE json_build_object('id', cm.id, 'name', cm.name) END,
                  'verifiedAt', ca.verified_at) ORDER BY ca.created_at, ca.id)
                FROM coverage_areas ca LEFT JOIN communities cm ON cm.id = ca.community_id
                WHERE ca.listing_id = l.id), '[]') AS coverage
       FROM listings l
       JOIN providers p  ON p.id = l.provider_id AND p.deleted_at IS NULL
       JOIN categories c ON c.id = l.category_id
       WHERE l.deleted_at IS NULL
         AND ($1::uuid IS NULL OR l.provider_id = $1)
         AND ($2::uuid IS NULL OR l.id = $2)
       ORDER BY l.created_at, l.id`,
      [by.providerId ?? null, by.listingId ?? null],
    );
    return rows.map((r) => ({
      id: r.id,
      providerId: r.provider_id,
      title: r.title,
      description: r.description,
      mode: r.mode,
      status: r.status,
      category: { id: r.category_id, slug: r.category_slug, name: r.category_name },
      coverage: r.coverage,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    }));
  }

  private async assertProvider(c: PoolClient, id: string): Promise<void> {
    const { rowCount } = await c.query(`SELECT 1 FROM providers WHERE id = $1 AND deleted_at IS NULL`, [id]);
    if (!rowCount) throw new NotFoundException('Fornecedor não encontrado');
  }

  protected async tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
}

async function assertCategory(c: PoolClient, id: string): Promise<void> {
  const { rowCount } = await c.query(`SELECT 1 FROM categories WHERE id = $1`, [id]);
  if (!rowCount) throw new BadRequestException('Categoria inexistente');
}

/**
 * Registra a ação no audit_logs. `actor_id` fica nulo até o login do Sprint 1.
 * Metadados guardam só nomes de campos e ids, nunca valores pessoais (LGPD).
 */
export async function audit(
  c: PoolClient,
  action: string,
  entity: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await c.query(
    `INSERT INTO audit_logs (actor_id, action, entity, entity_id, metadata) VALUES (NULL, $1, $2, $3, $4)`,
    [action, entity, entityId, JSON.stringify(metadata)],
  );
}

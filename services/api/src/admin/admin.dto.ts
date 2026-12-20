import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  COVERAGE_TYPES,
  MODERATION_STATUS,
  PROVIDER_KINDS,
  SERVICE_MODES,
  type AdminCoverageArea,
  type AdminListing,
  type AdminProvider,
  type AdminProviderLocation,
  type AdminProviderSummary,
  type CoverageType,
  type ModerationStatus,
  type Page,
  type ProviderKind,
  type ServiceMode,
} from '@lume/types';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CategorySummaryDto } from '../search/search.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Texto opcional: string vazia vira null (limpa o campo). */
const trimOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
/** Remove espaços, parênteses e hífens; mantém o "+" inicial. */
const phoneDigits = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/[\s().-]/g, '') || null : value;

/* ---------- Entrada ---------- */

export class ListProvidersQueryDto {
  @ApiPropertyOptional({ enum: MODERATION_STATUS })
  @IsOptional()
  @IsIn(MODERATION_STATUS)
  status?: ModerationStatus;

  @ApiPropertyOptional({ description: 'Parte do nome (sem diferenciar acentos)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}

export class CreateProviderDto {
  @ApiProperty({ enum: PROVIDER_KINDS })
  @IsIn(PROVIDER_KINDS)
  kind!: ProviderKind;

  @ApiProperty({ minLength: 2, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  displayName!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '+5511912345678' })
  @IsOptional()
  @Transform(phoneDigits)
  @Matches(/^\+?\d{8,15}$/, { message: 'phone deve ter de 8 a 15 dígitos' })
  phone?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '5511912345678',
    description: 'Formato E.164 sem "+": código do país + DDD + número',
  })
  @IsOptional()
  @Transform(phoneDigits)
  @Matches(/^[1-9]\d{9,14}$/, { message: 'whatsapp deve ser código do país + DDD + número, só dígitos' })
  whatsapp?: string | null;
}

export class UpdateProviderDto extends PartialType(CreateProviderDto) {}

export class CreateLocationDto {
  @ApiProperty({ example: 'Rua Exemplo, 100 - Vila Mariana, São Paulo' })
  @Transform(trim)
  @IsString()
  @Length(3, 300)
  address!: string;

  @ApiProperty() @Type(() => Number) @IsLatitude() lat!: number;
  @ApiProperty() @Type(() => Number) @IsLongitude() lng!: number;
}

export class CreateListingDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;

  @ApiProperty({ minLength: 2, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ enum: SERVICE_MODES })
  @IsIn(SERVICE_MODES)
  mode!: ServiceMode;
}

export class UpdateListingDto extends PartialType(CreateListingDto) {}

/* ---------- Saída ---------- */

class GeoPointOutDto {
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
}

class CommunityRefDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}

export class AdminCoverageAreaDto implements AdminCoverageArea {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: COVERAGE_TYPES }) type!: CoverageType;
  @ApiProperty({ type: Number, nullable: true }) radiusM!: number | null;
  @ApiProperty({ type: GeoPointOutDto, nullable: true }) center!: GeoPointOutDto | null;
  @ApiProperty({ type: Object, nullable: true, description: 'GeoJSON MultiPolygon (WGS84)' })
  polygon!: AdminCoverageArea['polygon'];
  @ApiProperty({ type: CommunityRefDto, nullable: true }) community!: CommunityRefDto | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) verifiedAt!: string | null;
}

export class AdminListingDto implements AdminListing {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) providerId!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ enum: SERVICE_MODES }) mode!: ServiceMode;
  @ApiProperty({ enum: MODERATION_STATUS }) status!: ModerationStatus;
  @ApiProperty({ type: CategorySummaryDto }) category!: CategorySummaryDto;
  @ApiProperty({ type: [AdminCoverageAreaDto] }) coverage!: AdminCoverageAreaDto[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class AdminProviderLocationDto implements AdminProviderLocation {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() address!: string;
  @ApiProperty({ type: GeoPointOutDto }) location!: GeoPointOutDto;
}

export class AdminProviderSummaryDto implements AdminProviderSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: PROVIDER_KINDS }) kind!: ProviderKind;
  @ApiProperty() displayName!: string;
  @ApiProperty({ enum: MODERATION_STATUS }) status!: ModerationStatus;
  @ApiProperty() listingCount!: number;
  @ApiProperty() pendingListingCount!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class AdminProviderPageDto implements Page<AdminProviderSummary> {
  @ApiProperty({ type: [AdminProviderSummaryDto] }) items!: AdminProviderSummaryDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class AdminProviderDto implements AdminProvider {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: PROVIDER_KINDS }) kind!: ProviderKind;
  @ApiProperty() displayName!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) whatsapp!: string | null;
  @ApiProperty({ enum: MODERATION_STATUS }) status!: ModerationStatus;
  @ApiProperty({ type: [AdminProviderLocationDto] }) locations!: AdminProviderLocationDto[];
  @ApiProperty({ type: [AdminListingDto] }) listings!: AdminListingDto[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

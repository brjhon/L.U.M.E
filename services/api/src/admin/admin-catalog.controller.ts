import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AdminCatalogService } from './admin-catalog.service';
import { AdminTokenGuard } from './admin-token.guard';
import {
  AdminListingDto,
  AdminProviderDto,
  AdminProviderLocationDto,
  AdminProviderPageDto,
  CreateListingDto,
  CreateLocationDto,
  CreateProviderDto,
  ListProvidersQueryDto,
  UpdateListingDto,
  UpdateProviderDto,
} from './admin.dto';

const uuid = new ParseUUIDPipe();

@ApiTags('admin')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'ADMIN_API_TOKEN ausente ou inválido' })
@UseGuards(AdminTokenGuard)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller({ path: 'admin', version: '1' })
export class AdminCatalogController {
  constructor(private readonly admin: AdminCatalogService) {}

  /* ---------- Fornecedores ---------- */

  @Get('providers')
  @ApiOperation({ summary: 'Lista fornecedores (filtro por status e nome)' })
  @ApiOkResponse({ type: AdminProviderPageDto })
  listProviders(@Query() q: ListProvidersQueryDto): Promise<AdminProviderPageDto> {
    return this.admin.listProviders(q);
  }

  @Post('providers')
  @ApiOperation({ summary: 'Cadastra fornecedor (começa PENDING, aguardando moderação)' })
  @ApiCreatedResponse({ type: AdminProviderDto })
  @ApiBadRequestResponse()
  createProvider(@Body() dto: CreateProviderDto): Promise<AdminProviderDto> {
    return this.admin.createProvider(dto);
  }

  @Get('providers/:id')
  @ApiOperation({ summary: 'Fornecedor com endereços, ofertas e cobertura' })
  @ApiOkResponse({ type: AdminProviderDto })
  @ApiNotFoundResponse()
  getProvider(@Param('id', uuid) id: string): Promise<AdminProviderDto> {
    return this.admin.getProvider(id);
  }

  @Patch('providers/:id')
  @ApiOkResponse({ type: AdminProviderDto })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  updateProvider(@Param('id', uuid) id: string, @Body() dto: UpdateProviderDto): Promise<AdminProviderDto> {
    return this.admin.updateProvider(id, dto);
  }

  @Delete('providers/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Exclui (lógico) o fornecedor e suas ofertas' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  async deleteProvider(@Param('id', uuid) id: string): Promise<void> {
    await this.admin.deleteProvider(id);
  }

  /* ---------- Endereços ---------- */

  @Post('providers/:id/locations')
  @ApiOperation({ summary: 'Adiciona endereço físico (usado na distância e em "Como chegar")' })
  @ApiCreatedResponse({ type: AdminProviderLocationDto })
  @ApiNotFoundResponse()
  addLocation(@Param('id', uuid) id: string, @Body() dto: CreateLocationDto): Promise<AdminProviderLocationDto> {
    return this.admin.addLocation(id, dto);
  }

  @Delete('providers/:id/locations/:locationId')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  async deleteLocation(
    @Param('id', uuid) id: string,
    @Param('locationId', uuid) locationId: string,
  ): Promise<void> {
    await this.admin.deleteLocation(id, locationId);
  }

  /* ---------- Ofertas ---------- */

  @Post('providers/:id/listings')
  @ApiOperation({ summary: 'Cadastra oferta (começa PENDING)' })
  @ApiCreatedResponse({ type: AdminListingDto })
  @ApiBadRequestResponse({ description: 'Categoria inexistente ou dados inválidos' })
  @ApiNotFoundResponse()
  createListing(@Param('id', uuid) id: string, @Body() dto: CreateListingDto): Promise<AdminListingDto> {
    return this.admin.createListing(id, dto);
  }

  @Get('listings/:id')
  @ApiOkResponse({ type: AdminListingDto })
  @ApiNotFoundResponse()
  getListing(@Param('id', uuid) id: string): Promise<AdminListingDto> {
    return this.admin.getListing(id);
  }

  @Patch('listings/:id')
  @ApiOkResponse({ type: AdminListingDto })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  updateListing(@Param('id', uuid) id: string, @Body() dto: UpdateListingDto): Promise<AdminListingDto> {
    return this.admin.updateListing(id, dto);
  }

  @Delete('listings/:id')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  async deleteListing(@Param('id', uuid) id: string): Promise<void> {
    await this.admin.deleteListing(id);
  }
}

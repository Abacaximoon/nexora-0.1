import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { JobsController, JobsService } from './admin/jobs';
import { OverviewController, OverviewService } from './admin/overview';
import { RolesController, RolesService } from './admin/roles';
import { SessionsAdminController } from './admin/sessions';
import { SettingsController } from './admin/settings';
import { UsersController, UsersService } from './admin/users';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { SessionService } from './auth/session.service';
import { RolesBootstrapService } from './bootstrap/roles.service';
import { CardsService } from './catalog/cards.service';
import { DiscoveryController } from './catalog/discovery.controller';
import { HomeService } from './catalog/home.service';
import { AuditService } from './core/audit.service';
import { ENV, type AppEnv } from './core/env';
import { ApiExceptionFilter } from './core/exception.filter';
import { PrismaService } from './core/prisma.service';
import { QueueService } from './core/queue.service';
import { RedisService } from './core/redis.service';
import { createValidationPipe } from './core/validation';
import { DestinationService } from './libraries/destination.service';
import { LibrariesController } from './libraries/libraries.controller';
import { LibrariesService } from './libraries/libraries.service';
import { InboxController } from './inbox/inbox.controller';
import { InboxService } from './inbox/inbox.service';
import { ArtworkController } from './media/artwork.controller';
import { ArtworkService } from './media/artwork.service';
import { LooseEpisodesController, LooseEpisodesService } from './media/loose-episodes';
import { MediaController } from './media/media.controller';
import { MediaService } from './media/media.service';
import { MetadataAdminController, MetadataItemController } from './metadata/controllers';
import { MetadataEngineProcessor } from './metadata/processor';
import { MetadataService } from './metadata/service';
import { PlayableService } from './media/playable.service';
import { ProgressController, ProgressService } from './playback/progress';
import { SetupController } from './setup/setup.controller';
import { SetupService } from './setup/setup.service';
import { StorageController } from './storage/storage.controller';
import { StorageService } from './storage/storage.service';
import { StreamController } from './stream/stream.controller';
import { HealthController } from './system/health.controller';
import { TmdbAdminController, TmdbItemController } from './tmdb/controllers';
import { TmdbItemService } from './tmdb/item.service';
import { TmdbProcessor } from './tmdb/processor';
import { TmdbService } from './tmdb/tmdb.service';
import { TvmazeAdminController, TvmazeItemController } from './tvmaze/controllers';
import { TvmazeItemService } from './tvmaze/item.service';
import { TvmazeService } from './tvmaze/tvmaze.service';
import { UploadsController } from './uploads/uploads.controller';
import { UploadsService } from './uploads/uploads.service';

@Module({})
export class AppModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        SetupController,
        AuthController,
        StorageController,
        LibrariesController,
        UsersController,
        RolesController,
        SessionsAdminController,
        SettingsController,
        OverviewController,
        JobsController,
        UploadsController,
        InboxController,
        LooseEpisodesController,
        MediaController,
        ArtworkController,
        StreamController,
        ProgressController,
        DiscoveryController,
        TmdbAdminController,
        TmdbItemController,
        TvmazeAdminController,
        TvmazeItemController,
        MetadataAdminController,
        MetadataItemController,
      ],
      providers: [
        { provide: ENV, useValue: env },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
        { provide: APP_PIPE, useFactory: createValidationPipe },
        PrismaService,
        RedisService,
        AuditService,
        SessionService,
        AuthService,
        RolesBootstrapService,
        StorageService,
        DestinationService,
        LibrariesService,
        SetupService,
        UsersService,
        RolesService,
        OverviewService,
        QueueService,
        JobsService,
        UploadsService,
        InboxService,
        CardsService,
        HomeService,
        PlayableService,
        LooseEpisodesService,
        MediaService,
        ArtworkService,
        ProgressService,
        TmdbService,
        TmdbItemService,
        TmdbProcessor,
        TvmazeService,
        TvmazeItemService,
        MetadataService,
        MetadataEngineProcessor,
      ],
    };
  }
}

// otplib / qrcode are ESM-only; the same shape as `app.bootstrap.spec.ts` (importing AppModule compiles two-fa.service).
jest.mock('otplib', () => ({
  generateSecret: jest.fn().mockReturnValue('JBSWY3DPEHPK3PXP'),
  generateURI: jest
    .fn()
    .mockReturnValue(
      'otpauth://totp/PC02:user@test.com?secret=JBSWY3DPEHPK3PXP&issuer=PC02',
    ),
  verify: jest.fn().mockResolvedValue({ valid: true }),
  generate: jest.fn().mockResolvedValue('123456'),
}));
jest.mock('qrcode', () => ({
  toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,fake'),
}));

// FIRST import of the file, on purpose: the application loads `AppModule` first, and the order in which the files are
// loaded decides which class of a cycle is still `undefined` when a decorator reads it. A spec that imports the register
// module alone loads the files in another order and cannot see what the real application does.
import { AppModule } from '../app.module';
import type { Type } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { StayRegisterModule } from './stay-register.module';

/** What Nest records for the constructor of a class (the same keys `@nestjs/common/constants` names). */
const PARAM_TYPES = 'design:paramtypes';
const OPTIONAL_PARAMS = 'optional:paramtypes';
const INJECT_TOKENS = 'self:paramtypes';

interface ForwardRefToken {
  forwardRef: () => unknown;
}

function isForwardRef(token: unknown): token is ForwardRefToken {
  return (
    typeof token === 'object' &&
    token !== null &&
    typeof (token as ForwardRefToken).forwardRef === 'function'
  );
}

interface OptionalDependency {
  owner: Type<unknown>;
  index: number;
  /**
   * `undefined` or `Object`: the class was not loaded yet when the decorator metadata was written (a cycle of imports).
   * TypeScript writes `Object` for a class it cannot see yet, so that is what a broken cycle looks like at run time.
   */
  token: unknown;
}

/** Every `@Optional()` constructor parameter of a provider or controller of the module, with the token Nest will look up. */
function optionalDependencies(module: Type<unknown>): OptionalDependency[] {
  const classes = [
    ...((Reflect.getMetadata('providers', module) as Type<unknown>[]) ?? []),
    ...((Reflect.getMetadata('controllers', module) as Type<unknown>[]) ?? []),
  ].filter((entry): entry is Type<unknown> => typeof entry === 'function');
  return optionalDependenciesOf(classes);
}

function optionalDependenciesOf(
  classes: Type<unknown>[],
): OptionalDependency[] {
  const found: OptionalDependency[] = [];
  for (const owner of classes) {
    const optional = (Reflect.getMetadata(OPTIONAL_PARAMS, owner) ??
      []) as number[];
    const types = (Reflect.getMetadata(PARAM_TYPES, owner) ?? []) as unknown[];
    const injected = (Reflect.getMetadata(INJECT_TOKENS, owner) ?? []) as {
      index: number;
      param: unknown;
    }[];
    for (const index of optional) {
      const chosen = injected.find((entry) => entry.index === index)?.param;
      const token = chosen !== undefined ? chosen : types[index];
      found.push({
        owner,
        index,
        token: isForwardRef(token) ? token.forwardRef() : token,
      });
    }
  }
  return found;
}

const unresolved = (token: unknown): boolean =>
  token === undefined || token === Object;

const label = (entry: OptionalDependency): string =>
  `${entry.owner.name} parameter #${entry.index}`;

/**
 * Optional parameters typed by an interface (an options object with defaults, never provided by a module): TypeScript
 * writes `Object` for them by design, so they look like a broken cycle and are not. Checked by reading each constructor
 * (OCR import); a new entry here needs the same reading.
 */
const OPTION_OBJECTS = [
  'OcrSessionsService parameter #1',
  'PdfSandbox parameter #0',
  'OcrFinaliser parameter #3',
  'ImageStorageService parameter #0',
  'OcrJobRunner parameter #3',
];

describe('the optional dependencies of the stay register, in the real application', () => {
  let privatePath: string;
  let publicPath: string;
  let app: TestingModule;

  beforeAll(async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    privatePath = path.join(os.tmpdir(), `pc02-wiring-priv-${process.pid}.pem`);
    publicPath = path.join(os.tmpdir(), `pc02-wiring-pub-${process.pid}.pem`);
    fs.writeFileSync(privatePath, privateKey);
    fs.writeFileSync(publicPath, publicKey);
    process.env.JWT_PRIVATE_KEY_PATH = privatePath;
    process.env.JWT_PUBLIC_KEY_PATH = publicPath;
    app = await Test.createTestingModule({ imports: [AppModule] }).compile();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    for (const file of [privatePath, publicPath]) {
      try {
        if (file) fs.unlinkSync(file);
      } catch {
        /* already gone */
      }
    }
  });

  it('finds the optional parameters of the register (the scan itself is not empty)', () => {
    const owners = new Set(
      optionalDependencies(StayRegisterModule).map((entry) => entry.owner.name),
    );
    expect(owners).toContain('StayEntryCommandService');
    expect(owners).toContain('StayLinkService');
  });

  it('knows the class of every optional parameter when the decorators are read (none is undefined by a cycle of imports)', () => {
    const unknownToken = optionalDependencies(StayRegisterModule)
      .filter((entry) => unresolved(entry.token))
      .map(label);
    expect(unknownToken).toEqual([]);
  });

  it('injects a provider into every optional parameter of the register (an optional one that is missing is a 500 at run time, not a start-up error)', () => {
    const missing: string[] = [];
    for (const entry of optionalDependencies(StayRegisterModule)) {
      if (unresolved(entry.token)) continue; // reported by the test above
      const provider = app.get(entry.token as Type<unknown>, { strict: false });
      const instance: Record<string, unknown> = app.get(entry.owner, {
        strict: false,
      });
      const held = Object.values(instance).some((value) => value === provider);
      if (provider === undefined || !held) missing.push(label(entry));
    }
    expect(missing).toEqual([]);
  });

  it('every optional parameter of every provider of the whole application knows its class (the same cycle elsewhere)', () => {
    const container = (
      app as unknown as {
        container: {
          getModules(): Map<
            unknown,
            {
              providers: Map<unknown, { metatype?: unknown; inject?: unknown }>;
              controllers: Map<
                unknown,
                { metatype?: unknown; inject?: unknown }
              >;
            }
          >;
        };
      }
    ).container;
    const classes = new Set<Type<unknown>>();
    for (const module of container.getModules().values())
      for (const wrapper of [
        ...module.providers.values(),
        ...module.controllers.values(),
      ])
        if (typeof wrapper.metatype === 'function' && !wrapper.inject)
          classes.add(wrapper.metatype as Type<unknown>);
    const broken = optionalDependenciesOf([...classes])
      .filter((entry) => unresolved(entry.token))
      .map(label)
      .filter((name) => !OPTION_OBJECTS.includes(name));
    expect(broken).toEqual([]);
  });
});

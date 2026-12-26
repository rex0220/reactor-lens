// 拡張子の無い読み込みと、JSON を、Node.js だけで読むための決まり。使い方: node --import ./hooks.mjs check-….mjs
import { registerHooks } from 'node:module';

registerHooks({
  resolve(name, context, next) {
    try {
      return next(name, context);
    } catch (error) {
      if (!name.startsWith('.')) throw error;
      try {
        return next(`${name}.ts`, context);
      } catch {
        return next(`${name}/index.ts`, context);
      }
    }
  },
  load: (url, context, next) => next(url, url.endsWith('.json') ? { ...context, importAttributes: { type: 'json' } } : context),
});

declare module "swagger-ui-dist/swagger-ui-bundle.js" {
  interface SwaggerUIOptions {
    readonly dom_id: string;
    readonly urls: readonly { readonly name: string; readonly url: string }[];
    readonly presets: readonly unknown[];
    readonly layout: string;
  }

  const SwaggerUIBundle: {
    (options: SwaggerUIOptions): unknown;
    readonly presets: { readonly apis: unknown };
  };
  export default SwaggerUIBundle;
}

declare module "swagger-ui-dist/swagger-ui-standalone-preset.js" {
  const SwaggerUIStandalonePreset: unknown;
  export default SwaggerUIStandalonePreset;
}

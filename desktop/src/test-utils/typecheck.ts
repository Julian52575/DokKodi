import ts from "typescript";
import { dirname, resolve } from "node:path";

/** Type-checks the plugins of a folder (their main.js) against its epikodi.d.ts, like an editor would. */
export function typecheckPlugins(pluginsDir: string): string[] {
  const configPath = resolve(pluginsDir, "jsconfig.json");
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(configPath), undefined, configPath);
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: { ...parsed.options, allowJs: true } });
  return ts
    .getPreEmitDiagnostics(program)
    .map((d) => {
      const where = d.file ? `${d.file.fileName.replace(pluginsDir, "")}:${d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}` : "";
      return `${where} ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`.trim();
    });
}

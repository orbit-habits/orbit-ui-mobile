import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

/**
 * Ticket 2903: the build of the API fails on a member outside a database entity that is set to `null!` (ORBIT0012, CODE-1).
 * It runs the real `dotnet build` with the real analyzer project. It needs the api checkout beside `ui`.
 */
const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
const api = resolve(process.env.ORBIT_API ?? join(ui, "..", "api"))
const missing = existsSync(join(api, "Orbit.slnx")) ? false : "the api checkout is not beside ui"
const analyzer = join(api, "src", "Orbit.Analyzers", "Orbit.Analyzers.csproj")

const build = (project) => {
  const result = spawnSync("dotnet", ["build", project, "--nologo", "-v", "q", "-clp:NoSummary"], { encoding: "utf8", env: { ...process.env, DOTNET_CLI_UI_LANGUAGE: "en", DOTNET_NOLOGO: "1" } })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

const buildSample = (source) => {
  const folder = mkdtempSync(join(tmpdir(), "null-forgiven-"))
  try {
    writeFileSync(join(folder, "Sample.csproj"), `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><TargetFramework>net10.0</TargetFramework><Nullable>enable</Nullable><AssemblyName>Orbit.Application</AssemblyName></PropertyGroup>
  <ItemGroup><ProjectReference Include="${analyzer}" OutputItemType="Analyzer" ReferenceOutputAssembly="false" PrivateAssets="all" /></ItemGroup>
</Project>
`)
    writeFileSync(join(folder, "Sample.cs"), source)
    return build(join(folder, "Sample.csproj"))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

test("the build fails on the instance that Pullfrog named at PendingOperationChangePreviewer.Offers.cs:109", { skip: missing, timeout: 600000 }, () => {
  const result = buildSample("public sealed record OfferPreparation(System.Guid UserId)\n{\n    public object Records { get; set; } = null!;\n}\n")
  assert.notEqual(result.status, 0, result.output)
  assert.match(result.output, /Sample\.cs\(3,\d+\): error ORBIT0012: .*CODING_STANDARDS\.md CODE-1\)\. Assign it at construction, mark it required, or declare it nullable/)
})

test("the build passes when the member is nullable", { skip: missing, timeout: 600000 }, () => {
  const result = buildSample("public sealed record OfferPreparation(System.Guid UserId)\n{\n    public object? Records { get; set; }\n}\n")
  assert.equal(result.status, 0, result.output)
})

test("the domain and the benchmarks of the API hold no member set to null!", { skip: missing, timeout: 900000 }, () => {
  for (const project of ["src/Orbit.Domain/Orbit.Domain.csproj", "bench/Orbit.Benchmarks/Orbit.Benchmarks.csproj"]) {
    const result = build(join(api, project))
    assert.equal(result.status, 0, `${project}\n${result.output}`)
    assert.doesNotMatch(result.output, /ORBIT0012/)
  }
})

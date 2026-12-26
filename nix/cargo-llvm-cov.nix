# cargo-llvm-cov, official release binary (static on Linux): Rust test coverage.
# Keep the version in sync with .github/workflows/ci-sast.yml.
# Bump: version, then the four hashes (`nix store prefetch-file <url>`).
{ pkgs, ... }:
let
  system = pkgs.stdenv.hostPlatform.system;
  target = {
    x86_64-linux = "x86_64-unknown-linux-musl";
    aarch64-linux = "aarch64-unknown-linux-musl";
    x86_64-darwin = "x86_64-apple-darwin";
    aarch64-darwin = "aarch64-apple-darwin";
  }.${system};
  hash = {
    x86_64-linux = "sha256-u7ghzQoE1xLYCmZ3JLhhOTc/31NOUc2/FY7ObZBhMmc=";
    aarch64-linux = "sha256-sWe6m3FcfSUFg7Oef1xp7ekeaOr+DUDStEexO7QnhQU=";
    x86_64-darwin = "sha256-AL2RKNEhLHZD96klExOZnzjU/6DcHeMJuKg+krfFRoM=";
    aarch64-darwin = "sha256-npE7BbDJdg3RFJvoJK8/V6ovUSPVRvahXyAL0k9IriE=";
  }.${system};
in
pkgs.stdenvNoCC.mkDerivation rec {
  pname = "cargo-llvm-cov";
  version = "0.9.4";
  src = pkgs.fetchurl {
    url = "https://github.com/taiki-e/cargo-llvm-cov/releases/download/v${version}/cargo-llvm-cov-${target}.tar.gz";
    inherit hash;
  };
  sourceRoot = ".";
  dontStrip = true;
  installPhase = "install -Dm755 cargo-llvm-cov $out/bin/cargo-llvm-cov";
}

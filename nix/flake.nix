{
  description = "Dev shell (Node.js)";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";
  };

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f system);
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          nodejs = if pkgs ? nodejs_22 then pkgs.nodejs_22 else pkgs.nodejs;
        in
        {
          default = pkgs.mkShell {
            packages = [
              nodejs
            ];
          };
        }
      );
    };
}

# Sourced by the repository scripts after changing to the Thermite root.
rev=$(node -p 'require("./blood/vendor.lock.json").blood.commit')
export PATH="$PWD/target/toolchains/$rev:$PATH:$HOME/.local/blood"

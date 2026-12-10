#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ ${SCREENSHOTTER_TEST_SESSION:-} != isolated ]]; then
    test_dir=$(mktemp -d /tmp/sst.XXXXXXXX)
    cleanup_files() {
        if [[ ${KEEP_SCREENSHOTTER_TEST:-0} == 1 ]]; then
            echo "Test session files at $test_dir"
        elif ! rm -rf -- "$test_dir" 2>/dev/null; then
            # An activated service may be finishing its last cache write.
            sleep 0.25
            rm -rf -- "$test_dir" || echo "Test session files remain at $test_dir" >&2
        fi
    }
    trap cleanup_files EXIT
    dbus-run-session -- env SCREENSHOTTER_TEST_SESSION=isolated SCREENSHOTTER_TEST_DIR="$test_dir" "$0" "$@"
    exit
fi

shell_options=(--nested)
if [[ ${1:-} == --headless ]]; then
    shell_options=(--headless --virtual-monitor 1280x800)
    export SCREENSHOTTER_TEST_HEADLESS=1
    shift
else
    unset SCREENSHOTTER_TEST_HEADLESS
    parent_runtime=${XDG_RUNTIME_DIR:?A graphical Wayland session is required}
    parent_socket=${WAYLAND_DISPLAY:?A graphical Wayland session is required}
    if [[ $parent_socket != /* ]]; then
        parent_socket="$parent_runtime/$parent_socket"
    fi
fi

source_dir=${1:-"$repo_dir/extension"}
if [[ ! -f "$source_dir/metadata.json" ]]; then
    echo "Missing extension metadata in $source_dir" >&2
    exit 1
fi
uuid=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["uuid"])' "$source_dir/metadata.json")
test_dir=${SCREENSHOTTER_TEST_DIR:?The test launcher must create an isolated directory}
extensions_dir="$test_dir/data/gnome-shell/extensions"
mkdir -p "$extensions_dir" "$test_dir"/{config,cache,state,pictures,runtime}
cp -r -- "$repo_dir/tests/driver" "$extensions_dir/screenshotter-test@local"
cp -r -- "$source_dir" "$extensions_dir/$uuid"
glib-compile-schemas --strict "$extensions_dir/$uuid/schemas"
printf 'XDG_PICTURES_DIR="%s"\n' "$test_dir/pictures" > "$test_dir/config/user-dirs.dirs"

export XDG_DATA_HOME="$test_dir/data" XDG_CONFIG_HOME="$test_dir/config"
export XDG_CACHE_HOME="$test_dir/cache" XDG_STATE_HOME="$test_dir/state"
export XDG_RUNTIME_DIR="$test_dir/runtime"
chmod 700 "$XDG_RUNTIME_DIR"
if [[ -v parent_socket ]]; then
    export WAYLAND_DISPLAY="$parent_socket"
else
    unset WAYLAND_DISPLAY
fi
unset GSETTINGS_BACKEND

cleanup() {
    if [[ -n ${shell_pid:-} ]]; then
        kill "$shell_pid" 2>/dev/null || true
        wait "$shell_pid" 2>/dev/null || true
    fi
}
trap cleanup EXIT

# Give activated services the isolated paths. The nested compositor can use
# the parent display for its window, while its clients use the private socket.
WAYLAND_DISPLAY=screenshotter-test dbus-update-activation-environment \
    XDG_DATA_HOME XDG_CONFIG_HOME XDG_CACHE_HOME XDG_STATE_HOME XDG_RUNTIME_DIR WAYLAND_DISPLAY DISPLAY=
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['screenshotter-test@local', '$uuid']"
gsettings set org.gnome.desktop.notifications show-banners false
export GSETTINGS_SCHEMA_DIR="$extensions_dir/$uuid/schemas"
gsettings set org.gnome.shell.extensions.screenshotter filename-prefix 'Test case'
SCREENSHOTTER_TEST_COPY_KEYS=$(gsettings get org.gnome.shell.extensions.screenshotter clipboard-shortcuts)
export SCREENSHOTTER_TEST_COPY_KEYS
unset GSETTINGS_SCHEMA_DIR

gnome-shell --mode=user "${shell_options[@]}" --wayland --no-x11 --sm-disable --wayland-display screenshotter-test \
    > "$test_dir/shell.log" 2>&1 &
shell_pid=$!
if ! gdbus wait --session --timeout 20 local.Screenshotter.Test; then
    cat "$test_dir/shell.log" >&2
    exit 1
fi
gnome-extensions info "$uuid"
if ! /usr/bin/python3 "$repo_dir/tests/nested.py" "$test_dir/pictures" "$uuid"; then
    tail -100 "$test_dir/shell.log" >&2
    exit 1
fi

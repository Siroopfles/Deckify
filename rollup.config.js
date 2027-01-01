import deckyPlugin from "@decky/rollup";

export default deckyPlugin({
  // Strip generated Rollup indentation without adding dependencies or breaking sourcemaps.
  output: {
    indent: false,
    compact: true,
  },
});
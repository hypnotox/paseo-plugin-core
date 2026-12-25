// Build metadata does not participate in SemVer precedence. Keep numeric
// identifiers as decimal strings so even large versions compare exactly.
export function parseVersion(version) {
    const parts = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version);
    const prerelease = parts?.[4]?.split(".") ?? [];
    if (!parts || prerelease.some((part) => !part || /^0\d+$/.test(part))) {
        throw new Error(`Invalid runtime version: ${version}`);
    }
    return [...parts.slice(1, 4), ...prerelease];
}
export function compareVersions(a, b) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const x = a[i];
        const y = b[i];
        if (x === undefined || y === undefined || x === y)
            continue;
        const xn = /^\d+$/.test(x);
        const yn = /^\d+$/.test(y);
        if (xn !== yn)
            return xn ? -1 : 1;
        if (xn && x.length !== y.length)
            return x.length - y.length;
        return x < y ? -1 : 1;
    }
    // A release beats a prerelease. Among prereleases, more identifiers win.
    return a.length === 3 || b.length === 3 ? b.length - a.length : a.length - b.length;
}

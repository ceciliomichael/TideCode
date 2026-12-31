export const excludedSearchDirectories = ['.tidecode', '.git', '.hg', '.svn', 'node_modules', '.pnpm-store', 'dist', 'build', 'coverage', '.next'] as const
const excluded = new Set<string>(excludedSearchDirectories)
export const excludedSearchDirectory = (name: string) => excluded.has(name.toLowerCase())

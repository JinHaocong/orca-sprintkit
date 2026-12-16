import { boot } from './workbench-shell.ts'

// Existing .sprintkit-config files still land on settings. Ignore their contents.
void boot('配置中心')

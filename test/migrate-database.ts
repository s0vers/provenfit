import { afterAll, beforeAll } from "vitest"

import { pool } from "@/lib/db/client"
import { migrate } from "@/lib/db/migrate"

beforeAll(migrate)
afterAll(() => pool.end())

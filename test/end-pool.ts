import { afterAll } from "vitest"

import { pool } from "@/lib/db/client"

afterAll(() => pool.end())

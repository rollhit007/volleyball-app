import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import { resolve } from 'path';

dotenv.config({ path: resolve('.env.local') });

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

async function main() {
  const gameId = '08a32d66-a886-45aa-95c5-236f01c80f4f'; // Based on typical URL structure, but let's just query players matching 'Seal'
  
  const { data: players } = await supabase.from('players').select('*').ilike('name', '%Seal%');
  console.log('Seals in DB:', players);
}

main();

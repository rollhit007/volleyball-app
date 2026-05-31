import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

async function run() {
  // 1. Rename 'Season 1' to 'NTU Sunig 2025'
  const { data: season1Data, error: season1Err } = await supabase
    .from('seasons')
    .update({ name: 'NTU Sunig 2025' })
    .eq('name', 'Season 1')
    .select()
    .single();

  if (season1Err) {
    console.error('Error renaming Season 1:', season1Err);
    // Ignore if not found, maybe already renamed
  } else {
    console.log('Renamed Season 1 to NTU Sunig 2025', season1Data.id);
  }

  // Delete 'Test Season'
  await supabase.from('seasons').delete().eq('name', 'Test Season');
  console.log('Deleted Test Season');

  // 2. Create 'TUV Just In 2026'
  const { data: newSeason, error: newSeasonErr } = await supabase
    .from('seasons')
    .insert({ name: 'TUV Just In 2026', is_active: true })
    .select()
    .single();

  if (newSeasonErr) {
    console.error('Error creating TUV Just In 2026:', newSeasonErr);
    return;
  }
  
  console.log('Created TUV Just In 2026', newSeason.id);

  // 3. Move TNC and UNUN to the new season
  const { error: moveErr } = await supabase
    .from('games')
    .update({ season_id: newSeason.id })
    .in('opponent_name', ['TNC', 'UNUN']);

  if (moveErr) {
    console.error('Error moving games:', moveErr);
  } else {
    console.log('Moved TNC and UNUN games to TUV Just In 2026');
  }

  console.log('Migration complete!');
}

run();

#!/usr/bin/env python3
"""Build the PanelCraft starter catalog from verified open sources.

Reads catalog/sources.json (provenance) and catalog/raw/<sourceId>/ (creator files, kept locally),
writes catalog/entries.json (the curation list) and public/catalog/{art,thumbs,manifest.json}.
Deterministic: fixed encoder options, no metadata, fixed generatedAt. Never deletes anything.
Usage: python3 scripts/build_starter_catalog.py
"""
import hashlib, io, json, os, re, subprocess, tarfile, zipfile
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'catalog', 'raw')
OUT = os.path.join(ROOT, 'public', 'catalog')
VERSION = '2026.12.01-4'
GENERATED = '2026-12-01T00:00:00Z'
BY = ('CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-3.0', 'CC-BY-SA-4.0')

# ---------------------------------------------------------------- curation

def bg(id, pack, name, src, file, genres, tags, style='anime', color='color', viewpoint='eye-level', crop=None, mono=False, mods=None):
    return dict(id=id, pack=pack, category='background', name=name, sourceId=src, file=file, genres=genres, tags=tags, style=style, color='mono' if mono else color,
                viewpoint=viewpoint, crop=crop, mono=mono, mods=mods)

ENTRIES = [
    # School & city backgrounds
    bg('bg-classroom-bright', 'school-city', 'Bright classroom', 'oga-classroom-002', 'classroom01_0.jpg', ['school', 'slice-of-life'], ['classroom', 'blackboard', 'day']),
    bg('bg-classroom-windows', 'school-city', 'Classroom windows', 'oga-classroom-002', 'classroom4.png', ['school', 'romance'], ['classroom', 'window', 'blinds']),
    bg('bg-classroom-empty', 'school-city', 'Empty classroom', 'oga-classroom-002', 'classroom001.jpg', ['school'], ['classroom', 'sunlight']),
    bg('bg-school-lockers', 'school-city', 'School lockers', 'oga-classroom-002', 'lockers_0.jpg', ['school'], ['lockers', 'hallway']),
    bg('bg-school-exterior', 'school-city', 'School building', 'oga-anime-school-exterior-homunculus', 'school.png', ['school'], ['exterior', 'day']),
    bg('bg-entrance-day', 'school-city', 'Entrance hall (day)', 'oga-hallway-daynight-lisadikaprio', 'entrance_-_brightly_lit.png', ['school', 'slice-of-life'], ['hallway', 'day']),
    bg('bg-entrance-night', 'school-city', 'Entrance hall (night)', 'oga-hallway-daynight-lisadikaprio', 'entrance_-_dark_night.png', ['school', 'horror'], ['hallway', 'night']),
    bg('bg-auditorium', 'school-city', 'School auditorium', 'oga-vn-auditorium-frances', 'audi_scaled_1.png', ['school'], ['stage', 'seats']),
    bg('bg-parlour', 'school-city', 'Parlour', 'oga-midnight68-interiors-2011', 'parlour001.jpg', ['slice-of-life'], ['home', 'interior']),
    # Fantasy & action backgrounds
    bg('bg-cold-mountain', 'fantasy-action', 'Cold mountain', 'oga-oil-painting-landscapes-jap', 'coldmountain.png', ['fantasy', 'adventure'], ['mountain', 'snow'], style='painterly'),
    bg('bg-desert-clouds', 'fantasy-action', 'Clouds over the desert', 'oga-oil-painting-landscapes-jap', 'cloudsinthedesert.png', ['fantasy', 'adventure'], ['desert', 'sky'], style='painterly'),
    bg('bg-swamp-sunset', 'fantasy-action', 'Swamp at sunset', 'oga-oil-painting-landscapes-jap', 'sunsetintheswamp.png', ['fantasy', 'horror'], ['swamp', 'sunset'], style='painterly'),
    # Monochrome manga backgrounds (public-domain woodblock prints, margins cropped, grayscale)
    bg('bg-mono-nihonbashi', 'mono-manga', 'Bridge at dawn (Hiroshige)', 'met-hiroshige-tokaido', 'DP122174.jpg', ['historical'], ['bridge', 'town', 'crowd'], style='ukiyo-e', crop=(0.06, 0.08, 0.94, 0.92), mono=True),
    bg('bg-mono-snow', 'mono-manga', 'Clear weather after snow (Hiroshige)', 'met-hiroshige-tokaido', 'DP123228.jpg', ['historical', 'fantasy'], ['snow', 'mountain', 'castle'], style='ukiyo-e', crop=(0.06, 0.08, 0.94, 0.92), mono=True),
    bg('bg-mono-shower', 'mono-manga', 'Sudden shower (Hiroshige)', 'met-hiroshige-tokaido', 'DP123216.jpg', ['historical', 'action'], ['rain', 'road'], style='ukiyo-e', crop=(0.06, 0.08, 0.94, 0.92), mono=True),
    bg('bg-mono-manga-street', 'mono-manga', 'Manga street sketch', 'oga-manga-bg-kutejnikov', 'manga_bg.jpg', ['slice-of-life'], ['street', 'ink'], style='ink', mono=True),
    bg('bg-town-street-night', 'school-city', 'Town street at night', 'oga-2dpixx-town-backgrounds', '2d_-_backgrounds_-_random_town_locations_0.zip!street_bg.png', ['slice-of-life', 'romance'], ['street', 'night', 'town'], style='vector', crop=(0.3, 0, 0.7, 1)),
    bg('bg-town-park-night', 'school-city', 'Park at night', 'oga-2dpixx-town-backgrounds', '2d_-_backgrounds_-_random_town_locations_0.zip!park_bg.png', ['romance', 'slice-of-life'], ['park', 'night'], style='vector', crop=(0.3, 0, 0.7, 1)),
    bg('bg-town-pub', 'school-city', 'Pub interior', 'oga-2dpixx-town-backgrounds', '2d_-_backgrounds_-_random_town_locations_0.zip!pub_bg.png', ['slice-of-life', 'comedy'], ['pub', 'interior'], style='vector', crop=(0.3, 0, 0.7, 1)),
    bg('bg-alley-outside', 'school-city', 'Back alley', 'oga-vn-backgrounds-queenofzan', 'visual novel style backgrounds.zip!outside.png', ['drama', 'horror'], ['alley', 'night', 'city']),
    bg('bg-bar', 'school-city', 'Bar', 'oga-vn-backgrounds-queenofzan', 'visual novel style backgrounds.zip!bar.png', ['drama', 'romance'], ['bar', 'night', 'interior']),
    bg('bg-dressing-room', 'school-city', 'Dressing room', 'oga-vn-backgrounds-queenofzan', 'visual novel style backgrounds.zip!dressing room.png', ['slice-of-life', 'drama'], ['backstage', 'mirror']),
    bg('bg-green-room', 'school-city', 'Green room', 'oga-vn-backgrounds-queenofzan', 'visual novel style backgrounds.zip!green room.png', ['slice-of-life'], ['backstage', 'sofa']),
    bg('bg-office-lobby', 'school-city', 'Office lobby', 'oga-company-lobby-fsvieira', 'lobby.zip!lobby/lobby.png', ['drama', 'slice-of-life'], ['office', 'lobby', 'city']),
    bg('bg-fantasy-forest', 'fantasy-action', 'Misty forest', 'oga-ardentryst-backdrops-trudgett', 'ardentryst-storysceneimages_v2.7z!Ardentryst-StorySceneImages_v2/Ardentryst-Background_Forest_Backing.png', ['fantasy', 'adventure'], ['forest', 'trees'], style='painterly'),
    bg('bg-ice-cave', 'fantasy-action', 'Ice cave', 'oga-ardentryst-backdrops-trudgett', 'ardentryst-storysceneimages_v2.7z!Ardentryst-StorySceneImages_v2/Ardentryst-Background_SnowCave_Backing.png', ['fantasy', 'action'], ['cave', 'ice', 'magic'], style='painterly'),
    bg('bg-frozen-lake', 'fantasy-action', 'Frozen lake', 'oga-ardentryst-backdrops-trudgett', 'ardentryst-storysceneimages_v2.7z!Ardentryst-StorySceneImages_v2/Ardentryst-Background_Snow_Backing.png', ['fantasy', 'adventure'], ['snow', 'mountain', 'lake'], style='painterly'),
    bg('bg-forest-altar', 'fantasy-action', 'Forest altar', 'oga-ardentryst-backdrops-trudgett', 'ardentryst-storysceneimages_v2.7z!Ardentryst-StorySceneImages_v2/Ardentryst-Altar_Entarya.png', ['fantasy'], ['altar', 'forest', 'shrine'], style='painterly'),
    bg('bg-sky-dawn', 'fantasy-action', 'Sky at dawn', 'oga-ardentryst-backdrops-trudgett', 'ardentryst-storysceneimages_v2.7z!Ardentryst-StorySceneImages_v2/Ardentryst-End.png', ['fantasy', 'romance'], ['sky', 'clouds'], style='painterly'),
    bg('bg-mono-fuji-view', 'mono-manga', 'Mount Fuji view (Hokusai)', 'met-hokusai-fugaku-hyakkei', '2013_732_a_c_a_06.jpg', ['historical', 'fantasy'], ['mountain', 'fuji'], style='woodblock', viewpoint='high', crop=(0.08, 0.1, 0.48, 0.9), mono=True, mods='Cropped one page from the book spread (paper edge and gutter removed); converted to grayscale with auto-contrast; scaled to fit 2400 px'),
    bg('bg-mono-fuji-crowd', 'mono-manga', 'Crowd under Fuji (Hokusai)', 'met-hokusai-fugaku-hyakkei', '2013_732_a_c_a_08.jpg', ['historical', 'fantasy'], ['crowd', 'town'], style='woodblock', viewpoint='high', crop=(0.52, 0.1, 0.92, 0.9), mono=True, mods='Cropped one page from the book spread (paper edge and gutter removed); converted to grayscale with auto-contrast; scaled to fit 2400 px'),
    bg('bg-mono-fuji-bamboo', 'mono-manga', 'Bamboo grove (Hokusai)', 'met-hokusai-fugaku-hyakkei', '2013_732_a_c_b_05.jpg', ['historical', 'fantasy'], ['bamboo', 'forest'], style='woodblock', viewpoint='high', crop=(0.52, 0.1, 0.92, 0.9), mono=True, mods='Cropped one page from the book spread (paper edge and gutter removed); converted to grayscale with auto-contrast; scaled to fit 2400 px'),
    bg('bg-mono-fuji-waves', 'mono-manga', 'Great waves (Hokusai)', 'met-hokusai-fugaku-hyakkei', '2013_732_a_c_b_10.jpg', ['historical', 'fantasy'], ['sea', 'waves'], style='woodblock', viewpoint='high', crop=(0.08, 0.1, 0.48, 0.9), mono=True, mods='Cropped one page from the book spread (paper edge and gutter removed); converted to grayscale with auto-contrast; scaled to fit 2400 px'),
    bg('bg-mono-sekien-mirage', 'mono-manga', 'Mirage palace (Sekien)', 'met-sekien-hyakki-shui', 'MET_2013_803_07.jpg', ['historical', 'fantasy'], ['sea', 'palace', 'yokai'], style='woodblock', viewpoint='high', crop=(0.08, 0.1, 0.48, 0.9), mono=True, mods='Cropped one page from the book spread (paper edge and gutter removed); converted to grayscale with auto-contrast; scaled to fit 2400 px'),
    bg('bg-mono-sekien-merfolk', 'mono-manga', 'Merfolk in waves (Sekien)', 'met-sekien-hyakki-shui', 'MET_2013_803_09.jpg', ['historical', 'fantasy'], ['sea', 'yokai'], style='woodblock', viewpoint='high', crop=(0.08, 0.1, 0.48, 0.9), mono=True, mods='Cropped one page from the book spread (paper edge and gutter removed); converted to grayscale with auto-contrast; scaled to fit 2400 px'),
    # Props: Ancient Armory sheets (blades up, grips at the bottom)
    *[dict(id=f'prop-{k}', pack='fantasy-action', category='prop', name=n, sourceId='oga-ancient-armory', file=f, comp=i, grip=g, genres=['fantasy', 'action', 'historical'], tags=t, style='vector', color='color', viewpoint='side')
      for (k, n, f, i, g, t) in [
          ('sword-falcata', 'Curved sword', 'swords_3.png', 5, 0.88, ['sword', 'blade']),
          ('sword-gladius', 'Short sword', 'swords_3.png', 6, 0.82, ['sword', 'blade']),
          ('sword-long', 'Long sword', 'swords_3.png', 1, 0.9, ['sword', 'blade']),
          ('sword-sickle', 'Sickle sword', 'swords_3.png', 3, 0.88, ['sword', 'blade']),
          ('axe-battle', 'Battle axe', 'axes.png', 0, 0.8, ['axe']),
          ('axe-bearded', 'Bearded axe', 'axes.png', 2, 0.8, ['axe']),
          ('spear-long', 'Spear', 'spears_2.png', 0, 0.65, ['spear', 'polearm']),
          ('shield-round', 'Round shield', 'shields_4.png', 0, 'center', ['shield']),
          ('shield-tall', 'Tall shield', 'shields_4.png', 2, 'center', ['shield']),
          ('shield-oval', 'Oval shield', 'shields_4.png', 3, 'center', ['shield']),
          ('sword-broad', 'Broad sword', 'swords_3.png', 7, 0.82, ['sword', 'blade']),
          ('sword-leaf', 'Leaf-blade sword', 'swords_3.png', 10, 0.82, ['sword', 'blade']),
          ('sword-short-2', 'Infantry sword', 'swords_3.png', 12, 0.82, ['sword', 'blade']),
          ('sword-cleaver', 'Cleaver sword', 'swords_3.png', 13, 0.88, ['sword', 'blade']),
          ('axe-hand', 'Hand axe', 'axes.png', 1, 0.8, ['axe']),
          ('axe-double', 'Double axe', 'axes.png', 3, 0.8, ['axe']),
          ('axe-long', 'Long axe', 'axes.png', 4, 0.8, ['axe']),
          ('spear-broad', 'Broad spear', 'spears_2.png', 1, 0.65, ['spear', 'polearm']),
          ('spear-war', 'War spear', 'spears_2.png', 2, 0.65, ['spear', 'polearm']),
          ('shield-round-2', 'Boss shield', 'shields_4.png', 1, 'center', ['shield']),
          ('shield-kite', 'Kite shield', 'shields_4.png', 4, 'center', ['shield']),
          ('shield-painted', 'Painted shield', 'shields_4.png', 5, 'center', ['shield']),
          ('shield-small', 'Small shield', 'shields_4.png', 6, 'center', ['shield']),
          ('knife-dagger', 'Dagger', 'knives_0.png', 0, 0.8, ['knife', 'dagger']),
          ('knife-curved', 'Curved knife', 'knives_0.png', 1, 0.8, ['knife', 'dagger']),
      ]],
    # Effects: game-icons.net (recoloured, transparent) and the kaboom explosion
    *[dict(id=f'fx-{k}', pack='fantasy-action', category='effect', name=n, sourceId=s, file=f, svgFill=c, genres=['action', 'fantasy'], tags=t, style='vector', color='color', viewpoint=None)
      for (k, n, s, f, c, t) in [
          ('bright-explosion', 'Bright explosion', 'game-icons-lorc', 'lorc--bright-explosion.svg', '#ff8a1f', ['explosion', 'impact']),
          ('spiky-explosion', 'Spiky explosion', 'game-icons-lorc', 'lorc--spiky-explosion.svg', '#ffcf1f', ['explosion', 'impact']),
          ('punch-blast', 'Punch blast', 'game-icons-lorc', 'lorc--punch-blast.svg', '#ff4d3d', ['impact', 'punch']),
          ('lightning', 'Lightning branches', 'game-icons-lorc', 'lorc--lightning-branches.svg', '#3fe0ff', ['lightning', 'magic']),
          ('saber-slash', 'Sword slash', 'game-icons-lorc', 'lorc--saber-slash.svg', '#e8f6ff', ['slash', 'sword']),
          ('claw-slashes', 'Claw slashes', 'game-icons-lorc', 'lorc--claw-slashes.svg', '#ff2d55', ['slash', 'monster']),
          ('fireball', 'Fireball', 'game-icons-lorc', 'lorc--fireball.svg', '#ff6a00', ['fire', 'magic']),
          ('fire-ring', 'Ring of fire', 'game-icons-lorc', 'lorc--fire-ring.svg', '#ff5a1f', ['fire', 'aura']),
          ('whirlwind', 'Whirlwind', 'game-icons-lorc', 'lorc--whirlwind.svg', '#9ff2ff', ['wind', 'speed']),
          ('sonic-boom', 'Sonic boom', 'game-icons-lorc', 'lorc--sonic-boom.svg', '#ffffff', ['speed', 'impact']),
          ('sun-rays', 'Radiant rays', 'game-icons-lorc', 'lorc--sun-radiations.svg', '#ffd84d', ['glow', 'reveal']),
          ('vortex', 'Vortex', 'game-icons-lorc', 'lorc--vortex.svg', '#b06bff', ['magic', 'portal']),
          ('water-splash', 'Water splash', 'game-icons-lorc', 'lorc--water-splash.svg', '#4db8ff', ['water']),
          ('sparkles', 'Sparkles', 'game-icons-delapouite', 'delapouite--sparkles.svg', '#fff27a', ['sparkle', 'romance']),
          ('crossed-slashes', 'Crossed slashes', 'game-icons-lorc', 'lorc--crossed-slashes.svg', '#ff3355', ['slash', 'sword']),
          ('focused-lightning', 'Focused lightning', 'game-icons-lorc', 'lorc--focused-lightning.svg', '#7fe8ff', ['lightning', 'magic']),
          ('impact-point', 'Impact point', 'game-icons-lorc', 'lorc--impact-point.svg', '#ffb31a', ['impact', 'hit']),
          ('dust-cloud', 'Dust cloud', 'game-icons-lorc', 'lorc--dust-cloud.svg', '#d9c7a3', ['dust', 'speed']),
          ('fire-wave', 'Fire wave', 'game-icons-lorc', 'lorc--fire-wave.svg', '#ff5a1f', ['fire', 'magic']),
          ('cracked-glass', 'Cracked glass', 'game-icons-lorc', 'lorc--cracked-glass.svg', '#e8f4ff', ['shock', 'break']),
          ('star-swirl', 'Star swirl', 'game-icons-lorc', 'lorc--star-swirl.svg', '#ffe066', ['dizzy', 'comedy']),
          ('explosion-rays', 'Explosion rays', 'game-icons-lorc', 'lorc--explosion-rays.svg', '#ff7a00', ['explosion', 'reveal']),
          ('ink-swirl', 'Ink swirl', 'game-icons-lorc', 'lorc--ink-swirl.svg', '#1d1a24', ['ink', 'mood']),
          ('laser-burst', 'Laser burst', 'game-icons-skoll', 'skoll--laser-burst.svg', '#ff3fd2', ['sci-fi', 'energy']),
      ]],
    *[dict(id=f'fx-pyro-fire-{i}', pack='fantasy-action', category='effect', name=f'Painted flame {i}', sourceId='oga-cute-pyromancer-laetissima', file={'ora': 'cutepyromancer.zip!cutepyromancer.ora', 'names': n}, genres=['fantasy', 'action'], tags=['fire', 'magic', 'painted'], style='painterly', color='color', viewpoint=None)
      for i, n in enumerate([['Fire'], ['Fire 2'], ['Fire 3'], ['Fire 4'], ['Fire 5', 'Fire 5 Color']], 1)],
    dict(id='fx-kaboom', pack='fantasy-action', category='effect', name='Comic explosion', sourceId='oga-comic-explosion-kaboom-beyer', file='Explosion_0.png', genres=['action', 'comedy'], tags=['explosion', 'kaboom'], style='vector', color='color', viewpoint=None),
    # Lettering and textures
    dict(id='lt-marker-bubbles', pack='school-city', category='lettering', name='Marker speech and thought bubbles', sourceId='openclipart-doodle-bubbles-kimabbott', file='Permanent-Marker-Thought-and-Speech-Bubble-with-Punctuation-2000px.png', genres=['comedy', 'slice-of-life'], tags=['balloon', 'hand-drawn'], style='ink', color='mono', viewpoint=None),
    dict(id='lt-speech-balloons', pack='mono-manga', category='lettering', name='Speech balloon set', sourceId='openclipart-comic-balloons-culturalibre', file='speech-balloons-2000px.png', genres=['any'], tags=['balloon', 'burst', 'thought'], style='vector', color='mono', viewpoint=None),
    *[dict(id=f'lt-balloon-{i}', pack='school-city', category='lettering', name=f'Hand-drawn balloon {i}', sourceId='oga-comic-speech-balloons-rawdanitsu', file=f'Comic_0.zip!Comic/comic-{i}.png', genres=['any'], tags=['balloon'], style='ink', color='mono', viewpoint=None) for i in range(1, 11)],
    dict(id='tx-paper-white', pack='mono-manga', category='texture', name='White paper', sourceId='ambientcg-paper', file='Paper001_2K-JPG.zip!Paper001_2K-JPG_Color.jpg', genres=['any'], tags=['paper'], style='photo-scan', color='color', viewpoint=None),
    dict(id='tx-paper-kraft', pack='mono-manga', category='texture', name='Kraft paper', sourceId='ambientcg-paper', file='Paper004_1K-JPG.zip!Paper004_1K-JPG_Color.jpg', genres=['any'], tags=['paper', 'brown'], style='photo-scan', color='color', viewpoint=None),
]

KUUDERE = 'kuudere_lisadikaprio.zip!KUUDERE LisadiKaprio'
PYRO_BODY = ['Outline', 'Shades', 'Highlights', 'Details', 'Color']
KITS = [
    dict(id='char-kuudere', pack='school-city', category='character', name='Kuudere student', sourceId='oga-kuudere-sprite-lisadikaprio', genres=['school', 'romance'], tags=['girl', 'student', 'uniform'], style='anime', singlePose=False,
         variants=[dict(pose=pose, outfit=o, expression=e, file=f'{KUUDERE}/{pose.upper()}/{o}/{e}.png') for pose in ['head up', 'head down'] for o in ['school uniform'] for e in ['neutral', 'smile', 'pissed', 'neutral blush', 'smile blush']]
         + [dict(pose='head up', outfit='casual', expression=e, file=f'{KUUDERE}/HEAD UP/casual/{e}.png') for e in ['neutral', 'smile']]),
    *[dict(id=f'char-{n.lower()}', pack='school-city', category='character', name=label, sourceId='oga-vn-characters-cabbit', genres=['school', 'slice-of-life'], tags=t, style='anime', singlePose=True,
           variants=[dict(pose='standing', outfit='default', expression=e.replace('_', ' ').lower(), file=f'VN_Characters_by_cabbit_KusSv.zip!VN Characters (by cabbit KusSv)/VN_{n}--{e}.png') for e in exprs])
      for (n, label, t, exprs) in [
          ('Anna', 'Anna', ['girl', 'student'], ['Duty_Smile', 'Broad_Smile', 'Blushing', 'Unhappy']),
          ('Dasha', 'Dasha', ['girl', 'student'], ['Duty_Smile', 'Broad_Smile', 'Unhappy']),
          ('Student', 'Student', ['boy', 'student'], ['Duty_Smile', 'Wide_Smile', 'Blushing', 'Puzzled', 'Unhappy']),
      ]],
    dict(id='char-codel', pack='school-city', category='character', name='Codel', sourceId='oga-codel-sprite-lisadikaprio', genres=['school', 'romance'], tags=['boy'], style='anime', singlePose=True,
         variants=[dict(pose='standing', outfit='default', expression=f'expression {i}', file=f'Codel_sprite.zip!Codel{i}.png') for i in [1, 2, 3, 4, 5, 6]]),
    *[dict(id=f'char-madameberry-{o}', pack='school-city', category='character', name=name, sourceId='oga-vn-characters-madameberry', genres=['school', 'slice-of-life'], tags=['girl', 'student', 'layered'], style='anime', singlePose=True,
           mods='Stacked the creator\'s skin, outline, face and hair layers into one figure per expression; trimmed; scaled to at most 2048 px.',
           variants=[dict(pose='standing', outfit=o, expression=ex, file={'layers': [f'VisualNovel_Set1_MadameBerry.zip!Set1_{b}_skin2.png', f'VisualNovel_Set1_MadameBerry.zip!Set1_{b}_outline.png', f'VisualNovel_Set1_MadameBerry.zip!face{f}.png', f'VisualNovel_Set1_MadameBerry.zip!hair{h}.png']})
                     for (f, ex) in [(4, 'neutral'), (3, 'smile'), (1, 'laughing'), (8, 'shocked'), (9, 'worried'), (6, 'sly')]])
      for (o, name, b, h) in [('hoodie', 'Student in a hoodie', 'body1', '2_color1'), ('dress', 'Student in a dress', 'body4', '1_color3')]],
    dict(id='char-pyromancer', pack='fantasy-action', category='character', name='Cute pyromancer', sourceId='oga-cute-pyromancer-laetissima', genres=['fantasy', 'comedy'], tags=['mage', 'fire', 'girl'], style='painterly', singlePose=True,
         mods='Composited the visible character layers of the creator\'s MyPaint .ora (fire layers left out; they are separate effects); trimmed; scaled to at most 2048 px.',
         variants=[dict(pose='casting', outfit='default', expression='default', file={'ora': 'cutepyromancer.zip!cutepyromancer.ora', 'names': PYRO_BODY})]),
    dict(id='char-lin-tongze', pack='school-city', category='character', name='Lin Tongze', sourceId='oga-lin-tongze-the13ruin', genres=['romance', 'slice-of-life', 'school'], tags=['girl', 'manhua', 'dress-up', 'modern'], style='manhua', singlePose=True,
         mods='Used the creator\'s exported outfit PNGs unchanged apart from trimming transparent margins and scaling to at most 2048 px.',
         variants=[dict(pose='standing (wave)', outfit=o, expression='smile', file=f) for f, o in [('feng_mian_.png', 'grey sweater and skirt'), ('shi_li_.png', 'qipao'), ('shi_li_1.png', 'apricot sweater'), ('shi_li_3.png', 'sweater and shorts'), ('shi_li_4.png', 'sweater and stockings'), ('shi_li_5.png', 'brown coat'), ('shi_li_6.png', 'red dress'), ('shi_li_7.png', 'white hair, bunny ears')]]),
    *[dict(id=f'char-fa-{i}', pack='school-city', category='character', name=n, sourceId='oga-fallingair-vn-sprites', genres=['school', 'drama'], tags=t, style='anime', singlePose=True,
           variants=[dict(pose='standing', outfit='default', expression=e, file=f'character_5.zip!cha {i}/image/pl{i} {e}.png') for e in ex])
      for (i, n, t, ex) in [
          (1, 'Green-haired student', ['girl', 'student'], ['happy', 'serious', 'surprise', 'sad', 'angry', 'blink']),
          (3, 'Fox-hood girl', ['girl', 'cute'], ['happy', 'shy', 'surprise', 'sad', 'doubt', 'confusion']),
          (4, 'Twin-tail girl', ['girl', 'idol'], ['normal', 'happy', 'shy', 'angry', 'worry', 'surprise']),
          (5, 'Silver-haired boy', ['boy', 'student'], ['blink', 'shy', 'surprise', 'sad', 'doubt', 'scoff']),
      ]],
    *[dict(id=f'cr-demon-{n}', pack='mono-manga', category='creature', name=f'Woodcut demon {k}', sourceId='oga-pantagruel-demons', genres=['fantasy', 'horror', 'historical'], tags=['demon', 'yokai', 'woodcut'], style='woodcut', singlePose=True,
           variants=[dict(pose='single pose', outfit='default', expression='default', file=f'deemonz-transparent.tar.gz!output-{n:03d}.png')])
      for k, n in enumerate([40, 60, 80, 100, 120, 140], 1)],
    *[dict(id=f'cr-{k}', pack='fantasy-action', category='creature', name=n, sourceId=s, genres=['fantasy', 'action'], tags=t, style=st, singlePose=True, variants=[dict(pose='single pose', outfit='default', expression='default', file=f)])
      for (k, n, s, f, t, st) in [
          ('dragon', 'Dragon portrait', 'oga-dragon-portrait-metashinryu', 'Dalenos.png', ['dragon'], 'pencil'),
          ('bandit-siren', 'Bandit siren', 'oga-watercolour-monsters-gibson', 'Bandit_Siren.png', ['monster', 'siren'], 'watercolour'),
          ('seraphim', 'Corrupted seraphim', 'oga-watercolour-monsters-gibson', 'Corrupted_Seraphim.png', ['monster', 'angel'], 'watercolour'),
          ('splash-elemental', 'Splash elemental', 'oga-watercolour-monsters-gibson', 'Splash_Elemental.png', ['monster', 'water'], 'watercolour'),
          ('bird', 'Monster bird', 'oga-monster-pack-ironthunder', 'Bird_4.png', ['monster', 'bird'], 'painterly'),
          ('lizard', 'Monster lizard', 'oga-monster-pack-ironthunder', 'Lizard_1.png', ['monster', 'lizard'], 'painterly'),
          ('snake', 'Monster snake', 'oga-monster-pack-ironthunder', 'Snake_2.png', ['monster', 'snake'], 'painterly'),
          ('spider', 'Monster spider', 'oga-monster-pack-ironthunder', 'Spider_1.png', ['monster', 'spider'], 'painterly'),
          ('plant', 'Monster plant', 'oga-monster-pack-ironthunder', 'Plant.png', ['monster', 'plant'], 'painterly'),
      ]],
]

PACKS = [
    dict(id='school-city', name='School & city', description='Classrooms, halls and town interiors with anime-style students.'),
    dict(id='fantasy-action', name='Fantasy & action', description='Painted landscapes, monsters, historical weapons and impact effects.'),
    dict(id='mono-manga', name='Monochrome manga', description='Public-domain woodblock scenes in grayscale, ink sketches, balloons and paper.'),
]

# ---------------------------------------------------------------- processing

def read(src, ref):
    parts = ref.split('!')
    data = open(os.path.join(RAW, src, parts[0]), 'rb').read()
    for m in parts[1:]:
        bio = io.BytesIO(data)
        if parts[0].endswith('.7z') and m is parts[1]:
            data = subprocess.run(['7z', 'x', '-so', os.path.join(RAW, src, parts[0]), m], capture_output=True, check=True).stdout
        elif zipfile.is_zipfile(bio):
            data = zipfile.ZipFile(bio).read(m)
        else:
            data = tarfile.open(fileobj=io.BytesIO(data)).extractfile(m).read()
    return data

def stack_layers(src, refs):
    """Composite same-canvas PNG layers bottom to top (layered character sets such as madameberry)."""
    base = None
    for ref in refs:
        im = Image.open(io.BytesIO(read(src, ref))).convert('RGBA')
        if base is None:
            base = Image.new('RGBA', im.size, (0, 0, 0, 0))
        if im.size != base.size:
            raise SystemExit(f'{src}: layer {ref} is {im.size}, expected {base.size}')
        base.alpha_composite(im)
    return base

def ora_compose(src, ref, names):
    """Composite named layers of an OpenRaster (.ora) file using its stack.xml offsets and opacity."""
    import xml.etree.ElementTree as ET
    z = zipfile.ZipFile(io.BytesIO(read(src, ref)))
    root = ET.fromstring(z.read('stack.xml'))
    W, H = int(root.get('w')), int(root.get('h'))
    layers = {l.get('name'): l for l in root.iter('layer')}
    missing = [n for n in names if n not in layers]
    if missing:
        raise SystemExit(f'{src}: ORA layers not found: {missing}')
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    # stack.xml lists the top layer first; composite bottom to top in that stack order.
    for l in reversed([l for l in root.iter('layer') if l.get('name') in names]):
        im = Image.open(io.BytesIO(z.read(l.get('src')))).convert('RGBA')
        op = float(l.get('opacity', '1'))
        if op < 1:
            im.putalpha(im.getchannel('A').point(lambda v: round(v * op)))
        layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        layer.paste(im, (int(l.get('x', 0)), int(l.get('y', 0))))
        out.alpha_composite(layer)
    return out

def load(src, spec):
    """An image spec: a file ref, {'layers': [refs]} or {'ora': ref, 'names': [...]}."""
    if isinstance(spec, dict) and 'ora' in spec:
        return ora_compose(src, spec['ora'], spec['names'])
    if isinstance(spec, dict) and 'layers' in spec:
        return stack_layers(src, spec['layers'])
    return Image.open(io.BytesIO(read(src, spec))).convert('RGBA')

def spec_refs(spec):
    if isinstance(spec, dict):
        return [spec['ora']] if 'ora' in spec else list(spec['layers'])
    return [spec]

_hash_ok = set()
def verify_inputs(sources, entry_id, src, refs):
    """Every creator file an entry uses must be recorded in sources.json with a matching SHA-256 and size."""
    listed = {f['name']: f for f in sources[src].get('files', [])}
    for ref in refs:
        top = ref.split('!')[0]
        name = f'{src}/{top}'
        if name in _hash_ok:
            continue
        rec = listed.get(name)
        if rec is None:
            raise SystemExit(f'{entry_id}: {name} is not recorded in catalog/sources.json')
        data = open(os.path.join(RAW, src, top), 'rb').read()
        if hashlib.sha256(data).hexdigest() != rec['sha256'] or len(data) != rec['bytes']:
            raise SystemExit(f'{entry_id}: {name} does not match its recorded hash or size')
        _hash_ok.add(name)

def svg_png(svg: bytes, fill: str, size=1024) -> Image.Image:
    s = svg.decode('utf8')
    s = re.sub(r'<path d="M0 0h512v512H0z"\s*/>', '', s)  # game-icons background square
    s = s.replace('fill="#fff"', f'fill="{fill}"')
    png = subprocess.run(['magick', '-background', 'none', '-density', str(72 * size // 512), 'svg:-', 'png:-'], input=s.encode(), capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(png)).convert('RGBA')

def trim(im, pad=2):
    bb = im.getchannel('A').point(lambda v: 255 if v > 4 else 0).getbbox()
    if not bb:
        return im, (0, 0)
    x0, y0 = max(0, bb[0] - pad), max(0, bb[1] - pad)
    return im.crop((x0, y0, min(im.width, bb[2] + pad), min(im.height, bb[3] + pad))), (x0, y0)

def fit(im, max_side):
    k = min(1.0, max_side / max(im.size))
    if k < 1:
        im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    return im, k

def encode(im, kind):
    b = io.BytesIO()
    if kind == 'jpeg':
        im.convert('RGB').save(b, 'JPEG', quality=88, optimize=True, progressive=False, subsampling=0)
        return b.getvalue(), 'image/jpeg', 'jpg'
    im.save(b, 'PNG', optimize=True, compress_level=9)
    return b.getvalue(), 'image/png', 'png'

def store_art(im, kind, anchors=None):
    data, mime, ext = encode(im, kind)
    sha = hashlib.sha256(data).hexdigest()
    path = os.path.join(OUT, 'art', f'{sha}.{ext}')
    if not os.path.exists(path):
        open(path, 'wb').write(data)
    return dict(file=f'art/{sha}.{ext}', sha256=sha, mime=mime, width=im.width, height=im.height, bytes=len(data), anchors=anchors or {})

def thumb(im, entry_id):
    t = im.convert('RGBA').copy()
    t.thumbnail((256, 256), Image.LANCZOS)
    canvas = Image.new('RGBA', t.size, (238, 238, 243, 255))
    canvas.alpha_composite(t)
    canvas.convert('RGB').save(os.path.join(OUT, 'thumbs', f'{entry_id}.webp'), 'WEBP', quality=80, method=6)
    return f'thumbs/{entry_id}.webp'

_comps = {}
def component(src, file, idx):
    key = (src, file)
    if key not in _comps:
        im = Image.open(io.BytesIO(read(src, file))).convert('RGBA')
        a = im.getchannel('A').point(lambda v: 255 if v > 8 else 0)
        sw, sh = a.width // 4, a.height // 4
        px = a.resize((sw, sh)).load()
        seen = bytearray(sw * sh)
        boxes = []
        for y in range(sh):
            for x in range(sw):
                if px[x, y] and not seen[y * sw + x]:
                    st = [(x, y)]; seen[y * sw + x] = 1; x0 = x1 = x; y0 = y1 = y; n = 0
                    while st:
                        cx, cy = st.pop(); n += 1
                        x0, x1, y0, y1 = min(x0, cx), max(x1, cx), min(y0, cy), max(y1, cy)
                        for nx in (cx - 1, cx, cx + 1):
                            for ny in (cy - 1, cy, cy + 1):
                                if 0 <= nx < sw and 0 <= ny < sh and px[nx, ny] and not seen[ny * sw + nx]:
                                    seen[ny * sw + nx] = 1; st.append((nx, ny))
                    if n > 40:
                        boxes.append((x0 * 4, y0 * 4, (x1 + 1) * 4, (y1 + 1) * 4))
        _comps[key] = (im, boxes)
    im, boxes = _comps[key]
    return im.crop(boxes[idx])

def build_single(e):
    src, cat = e['sourceId'], e['category']
    mods = []
    if cat == 'background':
        im = Image.open(io.BytesIO(read(src, e['file']))).convert('RGB')
        if e.get('crop'):
            x0, y0, x1, y1 = e['crop']
            im = im.crop((round(im.width * x0), round(im.height * y0), round(im.width * x1), round(im.height * y1)))
            mods.append('cropped the paper margins and museum edge')
        if e.get('mono'):
            im = ImageOps.autocontrast(ImageOps.grayscale(im), cutoff=1).convert('RGB')
            mods.append('converted to grayscale with auto-contrast')
        im, k = fit(im, 2400)
        if k < 1:
            mods.append(f'scaled to {max(im.size)} px on the long edge')
        return im, store_art(im, 'jpeg'), mods
    if 'svgFill' in e:
        im = svg_png(read(src, e['file']), e['svgFill'])
        mods.append(f'removed the black background square and recoloured to {e["svgFill"]}; rasterised to PNG')
    elif 'comp' in e:
        im = component(src, e['file'], e['comp'])
        mods.append(f'cut out item {e["comp"] + 1} from {e["file"]}')
    else:
        im = load(src, e['file'])
        if isinstance(e['file'], dict):
            mods.append('composited the named layers from the creator\'s layered file')
    im, _ = trim(im)
    im, k = fit(im, 1024)
    if k < 1:
        mods.append(f'scaled to {max(im.size)} px on the long edge')
    anchors = {}
    if cat == 'prop':
        g = e['grip']
        anchors['hand'] = {'x': im.width // 2, 'y': im.height // 2} if g == 'center' else {'x': im.width // 2, 'y': round(im.height * g)}
    return im, store_art(im, 'png', anchors), mods

def feet(im):
    a = im.getchannel('A')
    bb = a.getbbox()
    return {'x': (bb[0] + bb[2]) // 2, 'y': bb[3] - 1}

def build_kit(e):
    out = []
    first = None
    for v in e['variants']:
        im = load(e['sourceId'], v['file'])
        im, _ = trim(im)
        im, _ = fit(im, 2048)
        first = first or im
        name = f"{v['pose'].capitalize()} · {v['expression']}" + (f" ({v['outfit']})" if v['outfit'] != 'default' else '')
        out.append(dict(name=name, pose=v['pose'], expression=v['expression'], outfit=v['outfit'], art=store_art(im, 'png', {'feet': feet(im)})))
    return first, out

def main():
    os.makedirs(os.path.join(OUT, 'art'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'thumbs'), exist_ok=True)
    sources = json.load(open(os.path.join(ROOT, 'catalog', 'sources.json')))['sources']
    entries, used = [], set()
    for e in ENTRIES:
        verify_inputs(sources, e['id'], e['sourceId'], spec_refs(e['file']))
    for k in KITS:
        verify_inputs(sources, k['id'], k['sourceId'], [r for v in k['variants'] for r in spec_refs(v['file'])])
    for e in ENTRIES:
        im, art, mods = build_single(e)
        used.add(e['sourceId'])
        entries.append(dict(id=e['id'], pack=e['pack'], category=e['category'], name=e['name'], genres=e['genres'], style=e['style'], color=e['color'], viewpoint=e['viewpoint'], tags=e['tags'],
                            sourceId=e['sourceId'], sourceFiles=sorted({f"{e['sourceId']}/{r}" for r in spec_refs(e['file'])}), modifications=(e.get('mods') or ('; '.join(mods) or 'No changes')).capitalize() + '.',
                            thumb=thumb(im, e['id']), attributionRequired=sources[e['sourceId']]['license'] in BY, art=art))
    for k in KITS:
        im, variants = build_kit(k)
        used.add(k['sourceId'])
        entries.append(dict(id=k['id'], pack=k['pack'], category=k['category'], name=k['name'], genres=k['genres'], style=k['style'], color='color', viewpoint='front', tags=k['tags'],
                            sourceId=k['sourceId'], sourceFiles=sorted({f"{k['sourceId']}/{r}" for v in k['variants'] for r in spec_refs(v['file'])}),
                            modifications=k.get('mods', 'Trimmed transparent margins; scaled to at most 2048 px; no other changes.'), thumb=thumb(im, k['id']),
                            attributionRequired=sources[k['sourceId']]['license'] in BY,
                            kit=dict(poses=sorted({v['pose'] for v in k['variants']}), expressions=sorted({v['expression'] for v in k['variants']}), outfits=sorted({v['outfit'] for v in k['variants']}),
                                     singlePose=k['singlePose'], recolors=[], variants=variants)))
    def art_bytes(en):
        return en['art']['bytes'] if 'art' in en else sum(v['art']['bytes'] for v in en['kit']['variants'])
    packs = [dict(p, version=VERSION, entryIds=[en['id'] for en in entries if en['pack'] == p['id']], bytes=sum(art_bytes(en) for en in entries if en['pack'] == p['id'])) for p in PACKS]
    keep = ['id', 'title', 'creator', 'creatorUrl', 'sourceUrl', 'retrievedVia', 'license', 'licenseUrl', 'published', 'humanAuthorshipEvidence', 'attributionText', 'files']
    manifest = dict(schema=1, version=VERSION, generatedAt=GENERATED, packs=packs, sources={s: {k: sources[s].get(k) for k in keep} for s in sorted(used)}, entries=entries)
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1, ensure_ascii=False)
    json.dump(dict(entries=ENTRIES, kits=KITS, packs=PACKS), open(os.path.join(ROOT, 'catalog', 'entries.json'), 'w'), indent=1, ensure_ascii=False)
    cats = {}
    for en in entries:
        cats[en['category']] = cats.get(en['category'], 0) + 1
    print('entries', len(entries), cats, 'bytes', sum(p['bytes'] for p in packs))

if __name__ == '__main__':
    main()

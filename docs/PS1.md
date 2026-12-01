# The PS1 style

**Style → PS1** builds characters like late-90s console 3D: at most 6 sides around any part (small
bits 4), few rings, Gouraud (smooth) shading, a chunky pixel face (the face texture is painted in
3×3 blocks and exported with NEAREST filtering), every colour snapped to the first PlayStation's
15-bit palette (5 bits per channel), and no shine. Outfits, races, animations, sockets and fit
sliders all work as in every other style.

Two things that made PS1 games look like PS1 games only happen while rendering, so they belong in
the engine: **vertex wobble** (vertices snapped to a coarse screen grid) and **affine texture
warping** (textures not perspective-corrected). For Godot 4, a material like this does both. Put
it on the character's meshes (material override), with the exported face texture in `albedo_tex`
and each material's colour in `albedo`:

```glsl
shader_type spatial;
render_mode diffuse_lambert, specular_disabled;

uniform sampler2D albedo_tex : source_color, filter_nearest;
uniform vec4 albedo : source_color = vec4(1.0);
/** lower = wobblier (160 is about a 320x240 screen) */
uniform float snap_resolution = 160.0;
uniform bool affine_textures = true;

varying vec2 uv_affine;
varying float w_affine;

void vertex() {
	vec4 clip = PROJECTION_MATRIX * MODELVIEW_MATRIX * vec4(VERTEX, 1.0);
	vec2 res = vec2(snap_resolution, snap_resolution * VIEWPORT_SIZE.y / VIEWPORT_SIZE.x);
	clip.xy = floor(clip.xy / clip.w * res + 0.5) / res * clip.w;
	POSITION = clip;
	uv_affine = UV * clip.w;
	w_affine = clip.w;
}

void fragment() {
	vec2 uv = affine_textures ? uv_affine / w_affine : UV;
	vec4 c = texture(albedo_tex, uv) * albedo;
	ALBEDO = c.rgb;
}
```

This shader is a starting point and hasn't been tried in Godot from this repository; tune
`snap_resolution` to taste (and turn the effect off for the face if it swims too much).

(module
  (import "raster" "memory" (memory 1))
  ;; Verify that the bytes used directly as straight-alpha RGBA are opaque.
  ;; Four loads at once keep the test in CanvasKit's own memory.
  (func (export "opaque") (param $start i32) (param $rowBytes i32)
    (param $stride i32) (param $height i32) (result i32)
    (local $cursor i32) (local $end i32) (local $mask v128)
    (local.set $mask (i32x4.splat (i32.const 0xff000000)))
    (block $done
      (loop $row
        (br_if $done (i32.eqz (local.get $height)))
        (local.set $cursor (local.get $start))
        (local.set $end (i32.add (local.get $start) (local.get $rowBytes)))
        (block $tail
          (loop $group
            (br_if $tail (i32.lt_u (i32.sub (local.get $end) (local.get $cursor)) (i32.const 64)))
            (if (i32.eqz
              (i32x4.all_true (i32x4.eq (local.get $mask)
                (v128.and (local.get $mask)
                  (v128.and
                    (v128.and (v128.load (local.get $cursor)) (v128.load offset=16 (local.get $cursor)))
                    (v128.and (v128.load offset=32 (local.get $cursor)) (v128.load offset=48 (local.get $cursor))))))))
              (then (return (i32.const 0))))
            (local.set $cursor (i32.add (local.get $cursor) (i32.const 64)))
            (br $group)))
        (block $nextRow
          (loop $lastPixel
            (br_if $nextRow (i32.ge_u (local.get $cursor) (local.get $end)))
            (if (i32.ne (i32.load8_u offset=3 (local.get $cursor)) (i32.const 255))
              (then (return (i32.const 0))))
            (local.set $cursor (i32.add (local.get $cursor) (i32.const 4)))
            (br $lastPixel)))
        (local.set $start (i32.add (local.get $start) (local.get $stride)))
        (local.set $height (i32.sub (local.get $height) (i32.const 1)))
        (br $row)))
    (i32.const 1)))

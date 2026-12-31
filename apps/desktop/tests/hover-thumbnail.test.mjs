import test from 'node:test'
import assert from 'node:assert/strict'
import {staticPngDimensions, hoverSize, validHoverDimensions} from '../src/components/chat/hoverThumbnail.ts'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLVsAAAAASUVORK5CYII=','base64')
const exact = value => Uint8Array.from(value).buffer

test('only static PNG sizes are used; APNG and orientation metadata remain original', () => {
  assert.deepEqual(staticPngDimensions(exact(png)),{width:1,height:1})
  for(const type of ['acTL','eXIf']) {
    const chunk=Buffer.alloc(12);chunk.write(type,4,'ascii')
    assert.equal(staticPngDimensions(exact(Buffer.concat([png.subarray(0,33),chunk,png.subarray(33)]))),undefined)
  }
  assert.equal(staticPngDimensions(exact(png.subarray(0,36))),undefined)
  assert.equal(validHoverDimensions(6000,4000),true)
  assert.equal(validHoverDimensions(6001,4000),false)
  assert.deepEqual(hoverSize(6000,4000),{width:220,height:147})
  assert.deepEqual(hoverSize(1,1),{width:1,height:1})
})

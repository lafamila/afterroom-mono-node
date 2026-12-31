import test from 'node:test'
import assert from 'node:assert/strict'
import { program, upload } from '../public/graphics/program.mjs'
import { createSurfaces } from '../public/graphics/surfaces.mjs'

test('failed WebGL allocations never reach WebIDL calls as null handles', () => {
  const cleanup = []
  const gl = {
    createProgram: () => ({}), createShader: () => null, createVertexArray: () => ({}),
    createBuffer: () => null, createTexture: () => null, isContextLost: () => false,
    deleteProgram: () => cleanup.push('program'), deleteVertexArray: () => cleanup.push('vao'),
    shaderSource: () => assert.fail('shaderSource received a null shader'),
    bindBuffer: () => assert.fail('bound a null buffer'),
    bindTexture: () => assert.fail('bound a null texture'),
  }
  assert.throws(() => program(gl), /그래픽/)
  assert.throws(() => upload(gl, { vertices: [], indices: [] }), /그래픽/)
  assert.throws(() => createSurfaces(gl), /그래픽/)
  assert.deepEqual(cleanup, ['program', 'vao'])
  assert.throws(() => program({ ...gl, createProgram: () => null }), /그래픽/)
  assert.throws(() => upload({ ...gl, createVertexArray: () => null }, { indices: [] }), /그래픽/)
})

test('a failed compile deletes both the failed shader and its program', () => {
  const cleanup = []
  const gl = {
    createProgram: () => ({}), createShader: () => ({}), shaderSource() {}, compileShader() {},
    getShaderParameter: () => false, getShaderInfoLog: () => 'fixture shader failure',
    deleteProgram: () => cleanup.push('program'), deleteShader: () => cleanup.push('shader'),
  }
  assert.throws(() => program(gl), /fixture shader failure/)
  assert.deepEqual(cleanup, ['shader', 'program'])
})

test('the first texture is released if the second texture cannot be allocated', () => {
  const texture = {}
  let created = 0, released
  const gl = {
    createTexture: () => ++created === 1 ? texture : null,
    deleteTexture: handle => { released = handle },
    activeTexture() {}, bindTexture() {}, texStorage3D() {}, texParameteri() {},
  }
  assert.throws(() => createSurfaces(gl, true), /그래픽/)
  assert.equal(released, texture)
})

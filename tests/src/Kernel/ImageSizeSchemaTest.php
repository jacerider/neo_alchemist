<?php

declare(strict_types=1);

namespace Drupal\Tests\neo_alchemist\Kernel;

use Drupal\Core\Render\RenderContext;
use Drupal\KernelTests\KernelTestBase;
use Drupal\neo_alchemist\Entity\Component;
use PHPUnit\Framework\Attributes\Group;

/**
 * An image size passes core's prop validation in the form a template gets it.
 *
 * The value is keyed by its operation, an object to JSON Schema, while the
 * prop's leading type is array. Core added `object` to every prop's types
 * until 11.5, which hid the difference.
 *
 * @see \Drupal\neo_alchemist\Plugin\ComponentShape\ImageSize::preRenderValue()
 */
#[Group('neo_alchemist')]
class ImageSizeSchemaTest extends KernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'system',
    'user',
    'neo_settings',
    'neo_alchemist',
    'neo_alchemist_test',
  ];

  /**
   * A keyed size and an empty one both render.
   */
  public function testImageSizeRenders(): void {
    $component = Component::create([
      'id' => 'na_image_size',
      'label' => 'Image size fixture',
      'description' => 'Image size fixture',
      'component' => 'neo_alchemist_test:na_image_size',
      'status' => TRUE,
    ]);
    $component->save();

    $renderer = $this->container->get('renderer');
    $html = (string) $renderer->executeInRenderContext(new RenderContext(), function () use ($renderer, $component) {
      $build = $component->toRenderable();
      return $renderer->render($build);
    });

    $this->assertStringContainsString('1600x900', $html);
  }

}

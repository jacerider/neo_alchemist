<?php

declare(strict_types=1);

namespace Drupal\Tests\neo_alchemist\Kernel;

use Drupal\field\Entity\FieldConfig;
use Drupal\neo_alchemist\Plugin\Field\FieldType\ComponentTreeItem;
use PHPUnit\Framework\Attributes\Group;

/**
 * A component read after a write shows what was written.
 *
 * The tree item keeps the instances it has built. It used to hand the same one
 * out again after its values or place had changed, so code that wrote and then
 * read in one request saw the old component.
 *
 * @see \Drupal\neo_alchemist\Plugin\Field\FieldType\ComponentTreeItem::getComponent()
 */
#[Group('neo_alchemist')]
class ComponentReadAfterWriteTest extends HybridFieldKernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $field = FieldConfig::loadByName('entity_test', 'entity_test', static::FIELD_NAME);
    $field->setSetting('allow_custom', TRUE);
    $field->setSetting('defaults', []);
    $field->save();
    $this->resetFieldCaches('na_region_host');
  }

  /**
   * An item holding a region host and a leaf, both already read once.
   */
  private function item(): ComponentTreeItem {
    $list = $this->createTestEntity()->get(static::FIELD_NAME);
    $list->appendItem([]);
    $item = $list->first();
    assert($item instanceof ComponentTreeItem);
    $item->addComponent('host', 'na_region_host');
    $item->addComponent('leaf', 'na_leaf', $this->leafProps('BEFORE'));
    $this->assertSame('BEFORE', $item->getComponent('leaf')->getPropValues()['text']);
    $this->assertCount(2, $item->getComponents());
    return $item;
  }

  /**
   * Updated values are read back.
   */
  public function testUpdate(): void {
    $item = $this->item();
    $item->updateComponent('leaf', $this->leafProps('AFTER'));
    $this->assertSame('AFTER', $item->getComponent('leaf')->getPropValues()['text']);
  }

  /**
   * A component moved into a region knows where it is.
   */
  public function testRelocate(): void {
    $item = $this->item();
    $this->assertTrue($item->relocateComponent('leaf', 'host', 'body'));
    $this->assertSame('host', $item->getComponent('leaf')->getParentUuid());
    $this->assertSame('body', $item->getComponent('leaf')->getParentSlot());
  }

  /**
   * Replacing the item's whole value replaces its components.
   */
  public function testSetValue(): void {
    $item = $this->item();
    $before = $item->getValue();
    $item->updateComponent('leaf', $this->leafProps('AFTER'));
    $item->getComponent('leaf');
    $item->setValue($before);
    $this->assertSame('BEFORE', $item->getComponent('leaf')->getPropValues()['text']);
    $item->setValue([]);
    $this->assertNull($item->getComponent('leaf'));
  }

}
